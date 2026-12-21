fn main() {
    // **The macOS executable exports nothing.** ld64 puts every external symbol of an executable
    // into its dyld export trie, and thin LTO leaves tens of thousands of Rust symbols external —
    // tokio's and mongodb's generic instances above all — so the trie went from 0.6 MB to 4.8 MB per
    // slice, and their names into the string table with it. Nothing loads MixLab as a plugin or
    // looks a symbol up in it, so the trie has no reader. A link argument here rather than in
    // `.cargo/config.toml`, because a `RUSTFLAGS` set by CI replaces config rustflags wholesale;
    // and for the binary only, since the `cdylib` this package also declares must keep its exports.
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rustc-link-arg-bins=-Wl,-no_exported_symbols");
    }
    /* **The window's main thread gets an 8 MB stack on Windows, not the linker's default 1 MB.**
    Tauri runs a command's IPC handler on that thread, and builds and moves the command's future
    there, several copies of it at once. Every engine's restore sits in one `match` inside
    `sql_restore`, so the future is as big as the biggest of them, and a 64 KB buffer in ClickHouse's
    restore was enough to overflow 1 MB in a release build and close the window on every restore.
    That buffer is fixed, but nothing would catch the next one: a debug build does not overflow.
    Link arguments here rather than in `.cargo/config.toml`, for the reason above, and for the
    binary only, since the stack of the main thread is the executable's to set. */
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        const MAIN_THREAD_STACK: u32 = 8 * 1024 * 1024;
        match std::env::var("CARGO_CFG_TARGET_ENV").as_deref() {
            Ok("msvc") => println!("cargo:rustc-link-arg-bins=/STACK:{MAIN_THREAD_STACK}"),
            Ok("gnu") => println!("cargo:rustc-link-arg-bins=-Wl,--stack,{MAIN_THREAD_STACK}"),
            _ => {}
        }
    }
    tauri_build::build()
}
