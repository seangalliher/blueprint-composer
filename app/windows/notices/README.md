# Additional Windows notices

The locked Windows build includes these packages without a license file
in the package root. The fallback keys in write-native-notices.ps1 include
the package version. Review new versions against their published source.

- **alloc-stdlib 0.3.0** uses the [repository license](https://github.com/dropbox/rust-alloc-no-stdlib/blob/0a81fd6928ea3b33c8cd484aa4575d50ffb98012/LICENSE).
- **webview2-com 0.39.1** and **webview2-com-sys 0.39.1** use the [WebView2 Rust license](https://github.com/wravery/webview2-rs/blob/edc2caf886175ccaebe86078c9cfe1ae2a187328/LICENSE).
  **webview2-com-macros 0.8.1** has [identical license text](https://github.com/wravery/webview2-rs/blob/dffa41a8a46d3f5565eefbff2de57d38d399f158/LICENSE).
- **selectors 0.41.0** declares [MPL 2.0](https://www.mozilla.org/en-US/MPL/2.0/) in its [source archive](https://crates.io/api/v1/crates/selectors/0.41.0/download).
  The accompanying license text comes from the locked cssparser 0.38.0 package.

The upstream commits come from the Cargo VCS metadata inside each archive.
Verify the archive checksums against app/src-tauri/Cargo.lock before updating.
