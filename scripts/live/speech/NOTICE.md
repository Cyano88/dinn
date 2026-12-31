Dinn offline speech assets

The worker is derived from [vosk-browser 0.0.8](https://github.com/ccoreilly/vosk-browser) by Ciaran O'Reilly and contributors, using [Vosk](https://github.com/alphacep/vosk-api) by Alpha Cephei. Both are licensed under Apache 2.0. The modified worker uses the browser HTTP cache instead of IDBFS. No changes to speech inference. To reproduce, unpack npm pack vosk-browser@0.0.8 in this directory and run node vendor.cjs.

The [small US English model 0.15](https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip) by Alpha Cephei is licensed under Apache 2.0. Save as english.zip (SHA256 30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498) and run python model.py to repack without changing weights. See LICENSE.txt.
