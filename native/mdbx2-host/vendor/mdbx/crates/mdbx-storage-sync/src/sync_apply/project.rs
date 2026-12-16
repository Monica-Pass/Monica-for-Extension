use rusqlite::params;
use std::collections::{BTreeSet, HashMap};

use mdbx_core::model::ConflictObjectType;

use crate::repo::ConflictRepo;
use mdbx_storage_core::connection::VaultConnection;
use mdbx_storage_core::error::{StorageError, StorageResult};
use mdbx_storage_core::repo::{
    CollectionProfileRepo, CommitContext, CommitGraphRepo, ObjectVersionRepo, ProjectRepo,
    TombstoneRepo,
};
use mdbx_storage_core::sync_state::{ProjectRow, ProjectTagSetRow};

use super::{commit_graph_apply, commit_graph_apply::ObjectDecision, object_merge_apply};

pub fn apply_projects(
    conn: &VaultConnection,
    ctx: &CommitContext,
    projects: &[ProjectRow],
    tag_sets: Option<&[ProjectTagSetRow]>,
    fast_forward: bool,
) -> StorageResult<u32> {
    let mut tags = HashMap::new();
    for set in tag_sets.unwrap_or_default() {
        let normalized = set
            .tags
            .iter()
            .map(|t| t.trim().to_lowercase())
            .filter(|t| !t.is_empty())
            .collect::<BTreeSet<_>>();
        if tags.insert(set.project_id.as_str(), normalized).is_some() {
            return Err(StorageError::Validation("duplicate project tag set".into()));
        }
    }
    let mut conflicts = 0;
    for row in projects {
        if TombstoneRepo::is_permanently_purged(conn, "project", &row.project_id)? {
            continue;
        }
        let incoming_tags = tags.remove(row.project_id.as_str());
        let decision = commit_graph_apply::object_apply_decision(
            conn,
            "projects",
            "project_id",
            &row.project_id,
            &row.head_commit_id,
        )?;
        match decision {
            ObjectDecision::Insert => {
                conn.inner().execute(
                    "INSERT INTO projects (project_id, title_ct, summary_ct, group_id, icon_ref,
                     favorite, archived, deleted, tiga_mode_override, object_clock,
                     head_commit_id, attachment_count, created_at, updated_at,
                     created_by_device_id, updated_by_device_id)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)",
                    params![
                        row.project_id,
                        row.title_ct,
                        row.summary_ct,
                        row.group_id,
                        row.icon_ref,
                        row.favorite as i32,
                        row.archived as i32,
                        row.deleted as i32,
                        row.tiga_mode_override,
                        row.object_clock,
                        row.head_commit_id,
                        row.attachment_count as i64,
                        row.created_at,
                        row.updated_at,
                        row.created_by_device_id,
                        row.updated_by_device_id,
                    ],
                )?;
                if let Some(profile) = &row.collection_profile {
                    if profile.project_id != row.project_id {
                        return Err(StorageError::ConstraintViolation(
                            "collection profile project ID does not match project row".to_string(),
                        ));
                    }
                    CollectionProfileRepo::apply_synced_row(conn, profile)?;
                }
                if let Some(values) = incoming_tags {
                    ObjectVersionRepo::replace_tags(conn, &row.project_id, &values)?;
                }
                ObjectVersionRepo::record_project_current(
                    conn,
                    &row.head_commit_id,
                    &row.project_id,
                )?;
            }
            ObjectDecision::FastForward => {
                conn.inner().execute(
                    "UPDATE projects SET title_ct = ?2, summary_ct = ?3, group_id = ?4,
                     icon_ref = ?5, favorite = ?6, archived = ?7, deleted = ?8,
                     tiga_mode_override = ?9, object_clock = ?10, head_commit_id = ?11,
                     attachment_count = ?12, created_at = ?13, updated_at = ?14,
                     created_by_device_id = ?15, updated_by_device_id = ?16
                     WHERE project_id = ?1",
                    params![
                        row.project_id,
                        row.title_ct,
                        row.summary_ct,
                        row.group_id,
                        row.icon_ref,
                        row.favorite as i32,
                        row.archived as i32,
                        row.deleted as i32,
                        row.tiga_mode_override,
                        row.object_clock,
                        row.head_commit_id,
                        row.attachment_count as i64,
                        row.created_at,
                        row.updated_at,
                        row.created_by_device_id,
                        row.updated_by_device_id,
                    ],
                )?;
                if let Some(profile) = &row.collection_profile {
                    if profile.project_id != row.project_id {
                        return Err(StorageError::ConstraintViolation(
                            "collection profile project ID does not match project row".to_string(),
                        ));
                    }
                    CollectionProfileRepo::apply_synced_row(conn, profile)?;
                }
                if let Some(values) = incoming_tags {
                    ObjectVersionRepo::replace_tags(conn, &row.project_id, &values)?;
                }
                ObjectVersionRepo::record_project_current(
                    conn,
                    &row.head_commit_id,
                    &row.project_id,
                )?;
            }
            ObjectDecision::Conflict { local_head } => {
                let values = incoming_tags.map(|set| set.into_iter().collect::<Vec<_>>());
                ObjectVersionRepo::record_project_with_tags(
                    conn,
                    &row.head_commit_id,
                    row,
                    values.as_deref(),
                )?;
                conflicts += merge_or_record_project_conflict(conn, ctx, row, &local_head, values)?;
            }
            ObjectDecision::Skip => {
                // Older writers can advance a branch for tags alone, leaving the project head unchanged.
                if fast_forward {
                    if let Some(values) = incoming_tags {
                        let same_head: bool = conn.inner().query_row(
                            "SELECT head_commit_id=?2 FROM projects WHERE project_id=?1",
                            params![row.project_id, row.head_commit_id],
                            |r| r.get(0),
                        )?;
                        if same_head {
                            ObjectVersionRepo::replace_tags(conn, &row.project_id, &values)?;
                        }
                    }
                }
            }
        }
    }
    for (id, values) in tags {
        if !TombstoneRepo::is_permanently_purged(conn, "project", id)? {
            if fast_forward {
                ObjectVersionRepo::replace_tags(conn, id, &values)?;
            } else {
                merge_tags(conn, id, values, None)?;
            }
        }
    }
    Ok(conflicts)
}

fn merge_tags(
    conn: &VaultConnection,
    id: &str,
    incoming: BTreeSet<String>,
    base: Option<Vec<String>>,
) -> StorageResult<()> {
    let local = ObjectVersionRepo::current_tags(conn, id)?
        .into_iter()
        .collect::<BTreeSet<_>>();
    // Legacy snapshots without tags supply no evidence of removal.
    let base = base
        .unwrap_or_default()
        .into_iter()
        .collect::<BTreeSet<_>>();
    let merged = local
        .union(&incoming)
        .filter(|tag| !base.contains(*tag) || (local.contains(*tag) && incoming.contains(*tag)))
        .cloned()
        .collect();
    ObjectVersionRepo::replace_tags(conn, id, &merged)
}

fn merge_or_record_project_conflict(
    conn: &VaultConnection,
    ctx: &CommitContext,
    incoming: &ProjectRow,
    local_commit_id: &str,
    tags: Option<Vec<String>>,
) -> StorageResult<u32> {
    let incoming_commit_id = &incoming.head_commit_id;
    let Some(base_commit_id) =
        CommitGraphRepo::nearest_known_common_parent(conn, local_commit_id, incoming_commit_id)?
    else {
        return record_project_field_conflict(
            conn,
            ctx,
            &incoming.project_id,
            "unknown",
            local_commit_id,
            incoming_commit_id,
            &[String::from("<base>")],
        );
    };

    let Some(base_row) =
        ObjectVersionRepo::get_project(conn, &incoming.project_id, &base_commit_id)?
    else {
        return record_project_field_conflict(
            conn,
            ctx,
            &incoming.project_id,
            &base_commit_id,
            local_commit_id,
            incoming_commit_id,
            &[String::from("<base>")],
        );
    };

    let local_row =
        match ObjectVersionRepo::get_project(conn, &incoming.project_id, local_commit_id)? {
            Some(row) => row,
            None => ObjectVersionRepo::current_project_row(conn, &incoming.project_id)?,
        };

    let local_profile = local_row
        .collection_profile
        .clone()
        .or_else(|| base_row.collection_profile.clone());
    let incoming_profile = incoming
        .collection_profile
        .clone()
        .or_else(|| base_row.collection_profile.clone());

    let mut structural_conflicts = Vec::new();
    if local_row.deleted != incoming.deleted {
        structural_conflicts.push("deleted".to_string());
    }
    let title_ct = object_merge_apply::merge_ciphertext(
        Some(&base_row.title_ct),
        Some(&local_row.title_ct),
        Some(&incoming.title_ct),
        |value| ProjectRepo::decrypt_metadata(conn, &incoming.project_id, "title", value),
    )?;
    if title_ct.is_none() {
        structural_conflicts.push("title_ct".to_string());
    }
    let summary_ct = object_merge_apply::merge_ciphertext(
        base_row.summary_ct.as_deref(),
        local_row.summary_ct.as_deref(),
        incoming.summary_ct.as_deref(),
        |value| ProjectRepo::decrypt_metadata(conn, &incoming.project_id, "summary", value),
    )?;
    if summary_ct.is_none() {
        structural_conflicts.push("summary_ct".to_string());
    }
    if object_merge_apply::merge_value(&base_row.group_id, &local_row.group_id, &incoming.group_id)
        .is_none()
    {
        structural_conflicts.push("group_id".to_string());
    }
    if object_merge_apply::merge_value(&base_row.icon_ref, &local_row.icon_ref, &incoming.icon_ref)
        .is_none()
    {
        structural_conflicts.push("icon_ref".to_string());
    }
    if object_merge_apply::merge_value(&base_row.favorite, &local_row.favorite, &incoming.favorite)
        .is_none()
    {
        structural_conflicts.push("favorite".to_string());
    }
    if object_merge_apply::merge_value(&base_row.archived, &local_row.archived, &incoming.archived)
        .is_none()
    {
        structural_conflicts.push("archived".to_string());
    }
    if object_merge_apply::merge_value(
        &base_row.tiga_mode_override,
        &local_row.tiga_mode_override,
        &incoming.tiga_mode_override,
    )
    .is_none()
    {
        structural_conflicts.push("tiga_mode_override".to_string());
    }
    if object_merge_apply::merge_value(
        &base_row.collection_profile,
        &local_profile,
        &incoming_profile,
    )
    .is_none()
    {
        structural_conflicts.push("collection_profile".to_string());
    }

    if !structural_conflicts.is_empty() {
        return record_project_field_conflict(
            conn,
            ctx,
            &incoming.project_id,
            &base_commit_id,
            local_commit_id,
            incoming_commit_id,
            &structural_conflicts,
        );
    }

    if let Some(tags) = tags {
        let base =
            ObjectVersionRepo::project_version_tags(conn, &incoming.project_id, &base_commit_id)?;
        merge_tags(conn, &incoming.project_id, tags.into_iter().collect(), base)?;
    }
    apply_merged_project(
        conn,
        ctx,
        &base_row,
        &local_row,
        incoming,
        local_commit_id,
        (
            title_ct
                .flatten()
                .ok_or_else(|| StorageError::Validation("missing project title".into()))?,
            summary_ct.flatten(),
        ),
    )?;
    Ok(0)
}

fn apply_merged_project(
    conn: &VaultConnection,
    ctx: &CommitContext,
    base: &ProjectRow,
    local: &ProjectRow,
    incoming: &ProjectRow,
    local_commit_id: &str,
    (title_ct, summary_ct): (&[u8], Option<&[u8]>),
) -> StorageResult<()> {
    let incoming_commit_id = &incoming.head_commit_id;
    let mut parents = vec![local_commit_id.to_string()];
    if incoming_commit_id != local_commit_id {
        parents.push(incoming_commit_id.to_string());
    }
    let commit_id = ctx.create_commit(
        conn,
        "merge",
        "project",
        std::slice::from_ref(&incoming.project_id),
        &parents,
    )?;
    let now = chrono::Utc::now().to_rfc3339();
    let attachment_count = object_merge_apply::merge_value(
        &base.attachment_count,
        &local.attachment_count,
        &incoming.attachment_count,
    )
    .unwrap_or_else(|| std::cmp::max(local.attachment_count, incoming.attachment_count));
    let local_profile = local
        .collection_profile
        .clone()
        .or_else(|| base.collection_profile.clone());
    let incoming_profile = incoming
        .collection_profile
        .clone()
        .or_else(|| base.collection_profile.clone());
    let collection_profile = object_merge_apply::merge_value(
        &base.collection_profile,
        &local_profile,
        &incoming_profile,
    )
    .unwrap_or(local_profile);

    conn.inner().execute(
        "UPDATE projects SET title_ct = ?2, summary_ct = ?3, group_id = ?4,
         icon_ref = ?5, favorite = ?6, archived = ?7, deleted = ?8,
         tiga_mode_override = ?9, object_clock = ?10, head_commit_id = ?11,
         attachment_count = ?12, updated_at = ?13, updated_by_device_id = ?14
         WHERE project_id = ?1",
        params![
            incoming.project_id,
            title_ct,
            summary_ct,
            object_merge_apply::merge_value(&base.group_id, &local.group_id, &incoming.group_id)
                .unwrap_or_else(|| local.group_id.clone()),
            object_merge_apply::merge_value(&base.icon_ref, &local.icon_ref, &incoming.icon_ref)
                .unwrap_or_else(|| local.icon_ref.clone()),
            object_merge_apply::merge_value(&base.favorite, &local.favorite, &incoming.favorite)
                .unwrap_or(local.favorite) as i32,
            object_merge_apply::merge_value(&base.archived, &local.archived, &incoming.archived)
                .unwrap_or(local.archived) as i32,
            local.deleted as i32,
            object_merge_apply::merge_value(
                &base.tiga_mode_override,
                &local.tiga_mode_override,
                &incoming.tiga_mode_override,
            )
            .unwrap_or_else(|| local.tiga_mode_override.clone()),
            object_merge_apply::bump_object_clock(&local.object_clock),
            commit_id,
            attachment_count as i64,
            now,
            ctx.device_id,
        ],
    )?;
    if let Some(profile) = &collection_profile {
        CollectionProfileRepo::apply_synced_row(conn, profile)?;
    }
    ObjectVersionRepo::record_project_current(conn, &commit_id, &incoming.project_id)?;
    Ok(())
}

fn record_project_field_conflict(
    conn: &VaultConnection,
    ctx: &CommitContext,
    project_id: &str,
    base_commit_id: &str,
    local_commit_id: &str,
    incoming_commit_id: &str,
    fields: &[String],
) -> StorageResult<u32> {
    if ConflictRepo::has_unresolved_conflict(conn, ConflictObjectType::Project, project_id)? {
        return Ok(0);
    }
    ConflictRepo::create(
        conn,
        ctx,
        ConflictObjectType::Project,
        project_id,
        base_commit_id,
        local_commit_id,
        incoming_commit_id,
        fields,
    )?;
    Ok(1)
}
