pub fn random() -> Result<String,String> {
    use base64::{Engine,engine::general_purpose::URL_SAFE_NO_PAD};
    let mut bytes=[0;16];
    getrandom::fill(&mut bytes).map_err(|_| "无法生成配对码")?;
    Ok(URL_SAFE_NO_PAD.encode(bytes))
}
