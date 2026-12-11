# Media components

The side panel bundles React, React DOM, Scheduler, GSAP, Animate UI, Base UI and Motion with their runtime dependencies. [Panel notices and licenses](POPUP-LICENSES.txt)

Spool includes Mediabunny 1.66.5 and @mediabunny/mp3-encoder 1.66.5 by Vanilagy and contributors. Both are distributed under the Mozilla Public License 2.0. The MP3 module's package import is changed to a relative import of the bundled Mediabunny module. The worker is copied from the published package. The corresponding package source, including the original TypeScript, is available in the versioned archives. [Mediabunny source](https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.5.tgz) · [MP3 wrapper and worker source](https://registry.npmjs.org/@mediabunny/mp3-encoder/-/mp3-encoder-1.66.5.tgz) · [MPL 2.0](MPL-2.0.txt)

The worker includes the LAME MP3 encoder under the LGPL. Its notices and license are included alongside the worker. [LAME source](https://sourceforge.net/projects/lame/files/lame/3.100/) · [LAME license](LAME-LICENSE.txt) · [LGPL text](LAME-COPYING.txt)

Spool bundles m3u8-parser 7.2.1 and mpd-parser 1.4.1 with their dependencies in `playlists.mjs` to read HLS and DASH manifests locally. [Package and dependency licenses](PLAYLIST-LICENSES.txt) · [m3u8-parser source](https://registry.npmjs.org/m3u8-parser/-/m3u8-parser-7.2.1.tgz) · [mpd-parser source](https://registry.npmjs.org/mpd-parser/-/mpd-parser-1.4.1.tgz)

Spool bundles the SABR stream and format helpers from googlevideo 5.2.0 with @bufbuild/protobuf 2.17.0. [Licenses](SABR-LICENSES.txt) · [googlevideo source](https://registry.npmjs.org/googlevideo/-/googlevideo-5.2.0.tgz) · [Protobuf source](https://github.com/bufbuild/protobuf-es/tree/v2.17.0)
