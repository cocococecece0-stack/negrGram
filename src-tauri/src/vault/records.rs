use aes_gcm::{
    aead::{rand_core::RngCore, Aead, OsRng},
    Aes256Gcm, Nonce,
};
use rusqlite::{functions::FunctionFlags, Connection};
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
pub(crate) fn seal(key: &Aes256Gcm, plain: &[u8]) -> rusqlite::Result<Vec<u8>> {
    let mut nonce = [0; 12];
    OsRng.fill_bytes(&mut nonce);
    let mut data = nonce.to_vec();
    data.extend(
        key.encrypt(Nonce::from_slice(&nonce), plain)
            .map_err(|_| rusqlite::Error::InvalidQuery)?,
    );
    Ok(data)
}
pub(crate) fn open(key: &Aes256Gcm, data: &[u8]) -> rusqlite::Result<Vec<u8>> {
    if data.len() < 28 {
        return Err(rusqlite::Error::InvalidQuery);
    }
    key.decrypt(Nonce::from_slice(&data[..12]), &data[12..])
        .map_err(|_| {
            rusqlite::Error::UserFunctionError("Не удалось проверить подлинность архива".into())
        })
}
pub fn bind(db: &Connection, key: Aes256Gcm) -> Result<()> {
    let enc = key.clone();
    let flags = FunctionFlags::SQLITE_UTF8 | FunctionFlags::SQLITE_DIRECTONLY;
    db.create_scalar_function("seal", 1, flags, move |ctx| {
        seal(&enc, ctx.get_raw(0).as_bytes()?)
    })?;
    db.create_scalar_function("unseal", 1, flags, move |ctx| {
        let bytes = open(&key, ctx.get_raw(0).as_blob()?)?;
        String::from_utf8(bytes).map_err(|e| rusqlite::Error::UserFunctionError(Box::new(e)))
    })?;
    Ok(())
}
