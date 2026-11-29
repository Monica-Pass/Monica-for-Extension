/** The requested policy is part of the success boundary. Unsupported browsers
 * must not silently turn critical recovery writes into relaxed transactions. */
export function strictWriteTransaction(database: IDBDatabase, stores: string | string[]): IDBTransaction {
  const transaction = database.transaction(stores, 'readwrite', { durability: 'strict' });
  if (transaction.durability !== 'strict') {
    transaction.abort();
    throw new Error('浏览器不支持严格持久保存，已停止写入并保留原始数据。请更新浏览器后重试。');
  }
  return transaction;
}
