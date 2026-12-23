# Additional Windows notices

## Application dependencies

The notice writer reads the installed application packages and checks their
versions against the lockfile. It includes bundled license files and notices
and extracts the License section from the isarray 1.0.0 README. These pinned
exceptions supply missing root files for the following versions.

- **@microsoft/agent-host-protocol 1.1.0** uses the [v1.1.0 license](https://github.com/microsoft/agent-host-protocol/blob/a501ea480fde1adc2675243039cb6195085f4b96/LICENSE).
- **react-compiler-runtime 1.0.0** uses the [license at its npm gitHead](https://github.com/facebook/react/blob/5c15c1cd3442f28044217703b5625f98c40042ee/LICENSE).
- **saxes** has identical license files at [v5.0.1](https://github.com/lddubeau/saxes/blob/6ef6a275b20f19cb67808daf0d8f64e06aaf5b0e/LICENSE) and [v6.0.0](https://github.com/lddubeau/saxes/blob/211fa0ebec9b628affc09219199639887174bfc3/LICENSE).

Review the upstream source before adding a new exception. Run
`node --test windows/app-notices.check.mjs` in app after `npm ci`.
The inventory covers the production application lockfile. The optional
Studio bridge is installed separately and needs its own review.

## Native dependencies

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
