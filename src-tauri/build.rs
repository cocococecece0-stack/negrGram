fn main() {
    for key in ["TG_API_ID", "TG_API_HASH"] {
        println!("cargo:rerun-if-env-changed={key}");
        if let Ok(v) = std::env::var(key) {
            println!("cargo:rustc-env={key}={v}");
        }
    }
    tauri_build::build()
}
