package takagi.ru.monica.utils;

import org.json.JSONObject;
import kotlinx.serialization.json.Json;
import kotlinx.serialization.json.JsonObject;
import takagi.ru.monica.data.BackupEncryptionFormat;
import takagi.ru.monica.passkey.PasskeyBackupPortabilityPolicy;
import takagi.ru.monica.passkey.PasskeyBlobMaterial;
import takagi.ru.monica.passkey.PasskeyPrf;
import takagi.ru.monica.passkey.PasskeyPrivateKeySupport;
import takagi.ru.monica.passkey.PasskeyRegistrationPrf;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.security.*;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.X509EncodedKeySpec;
import java.util.Arrays;
import java.util.Base64;
import java.util.zip.*;

/** Device-side codec interop using the unmodified Android 335 debug APK, without opening an app vault. */
public final class PasskeyPrfInterop {
    private static final String RP = "prf.example.test", PASSWORD = "Synthetic ZIP test password 335";
    private static final PasskeyPrivateKeySupport KEYS = PasskeyPrivateKeySupport.INSTANCE;
    private static final PasskeyBackupPortabilityPolicy BACKUP = PasskeyBackupPortabilityPolicy.INSTANCE;
    private static final PortableBackupCrypto CRYPTO = PortableBackupCrypto.INSTANCE;
    private static String url(byte[] bytes) { return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes); }
    private static byte[] unbase(String s) { return Base64.getDecoder().decode(s.replace('-', '+').replace('_', '/')); }
    private static String digest(String encoded) throws Exception {
        StringBuilder hex = new StringBuilder();
        for (byte b : MessageDigest.getInstance("SHA-256").digest(unbase(encoded))) hex.append(String.format("%02x", b & 255));
        return hex.toString();
    }
    private static JSONObject prf() throws Exception {
        return new JSONObject().put("eval", new JSONObject().put("first", url(new byte[]{0, (byte)255, 17})).put("second", ""));
    }
    private static void check(boolean valid) { if (!valid) throw new AssertionError("Synthetic PRF fixture mismatch"); }
    private static void create(Path root) throws Exception {
        KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
        generator.initialize(new ECGenParameterSpec("secp256r1"));
        KeyPair pair = generator.generateKeyPair();
        byte[] handle = new byte[32]; new SecureRandom().nextBytes(handle);
        String id = url(handle), spki = Base64.getEncoder().encodeToString(pair.getPublic().getEncoded());
        PasskeyRegistrationPrf registration = PasskeyRegistrationPrf.Companion.prepare(
            new JSONObject().put("prf", prf()), id, true, () -> "https://" + RP);
        check(registration != null && registration.getClientOutput().getBoolean("enabled"));
        String bundled = registration.bindTo(Base64.getEncoder().encodeToString(pair.getPrivate().getEncoded()));
        PasskeyBackupPortabilityPolicy.ExportDecision result = BACKUP.prepareExport(true, bundled, v -> v, KEYS::exportPkcs8Base64, v -> null);
        String material = ((PasskeyBackupPortabilityPolicy.ExportDecision.Ready) result).getPrivateKeyMaterial();
        PasskeyBackupEntry record = new PasskeyBackupEntry(id, RP, "PRF fixture", "AQ", "synthetic", "Synthetic", -7, spki,
            material, System.currentTimeMillis(), System.currentTimeMillis(), 0, null, true, false, "internal", "", 0L, true, true, "", null, "BW_COMPAT", null);
        byte[] json = Json.Default.encodeToString(PasskeyBackupEntry.Companion.serializer(), record).getBytes(StandardCharsets.UTF_8);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(out)) {
            zip.putNextEntry(new ZipEntry("folders/_default/passkeys/passkey_" + id + ".json"));
            zip.write(json); zip.closeEntry();
        } finally { Arrays.fill(json, (byte)0); }
        byte[] plaintext = out.toByteArray();
        try { Files.write(root.resolve("android.enc.zip"), CRYPTO.encrypt(plaintext, PASSWORD, BackupEncryptionFormat.COMPATIBLE_V1)); }
        finally { Arrays.fill(plaintext, (byte)0); }
        JSONObject client = registration.getClientOutput().getJSONObject("results");
        JSONObject receipt = new JSONObject().put("id", id).put("spki", spki)
            .put("first", digest(client.getString("first"))).put("second", digest(client.getString("second")));
        Files.write(root.resolve("android-public.json"), receipt.toString().getBytes(StandardCharsets.UTF_8));
    }
    private static void verify(Path root, String file, String reference) throws Exception {
        JSONObject expected = new JSONObject(new String(Files.readAllBytes(root.resolve(reference + "-public.json")), StandardCharsets.UTF_8));
        byte[] plaintext = CRYPTO.decrypt(Files.readAllBytes(root.resolve(file + ".enc.zip")), PASSWORD);
        JSONObject record = null;
        try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(plaintext))) {
            ZipEntry entry;
            while ((entry = zip.getNextEntry()) != null) if (entry.getName().contains("/passkeys/") && entry.getName().endsWith(".json")) {
                check(record == null);
                record = new JSONObject(new String(zip.readAllBytes(), StandardCharsets.UTF_8));
            }
        } finally { Arrays.fill(plaintext, (byte)0); }
        check(record != null && RP.equals(record.getString("rpId")) && expected.getString("id").equals(record.getString("credentialId")));
        PasskeyBackupPortabilityPolicy.RestoreDecision restored = BACKUP.prepareRestore(record.getString("privateKeyAlias"), v -> v, KEYS::exportPkcs8Base64);
        check(!restored.getPrivateKeyMissing());
        PasskeyBlobMaterial.Parts parts = PasskeyBlobMaterial.INSTANCE.unpack(restored.getPrivateKeyMaterial());
        JsonObject hmac = (JsonObject) parts.getBlobs().getFields().get("hmacCredentials");
        JSONObject outputs = PasskeyPrf.INSTANCE.evaluateVerified(hmac, prf(), expected.getString("id"), null).getJSONObject("results");
        for (String name : new String[]{"first", "second"}) check(digest(outputs.getString(name)).equals(expected.getString(name)));
        byte[] challenge = new byte[32]; new SecureRandom().nextBytes(challenge);
        PrivateKey key = KEYS.decodeFlexiblePrivateKey(parts.getKey()).getPrivateKey();
        Signature signing = KEYS.createSignature(key, -7); signing.initSign(key); signing.update(challenge);
        byte[] signature = signing.sign();
        PublicKey original = KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(unbase(expected.getString("spki"))));
        check(Arrays.equals(original.getEncoded(), unbase(record.getString("publicKey"))));
        Signature verifier = Signature.getInstance("SHA256withECDSA");
        verifier.initVerify(original); verifier.update(challenge); check(verifier.verify(signature));
    }
    public static void main(String[] args) throws Exception {
        if (args.length != 2) throw new IllegalArgumentException("create|verify and synthetic fixture directory required");
        Path root = Paths.get(args[1]);
        if ("create".equals(args[0])) create(root);
        else if ("verify".equals(args[0])) { verify(root, "browser", "browser"); verify(root, "android-return", "android"); }
        else throw new IllegalArgumentException("Unknown stage");
        System.out.println("PASS " + args[0]);
    }
}
