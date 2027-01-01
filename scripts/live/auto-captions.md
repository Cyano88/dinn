# Studio auto captions

For public broadcasts in the Dinn dashboard, the creator can turn on **Auto captions** before or during a stream. The existing on-device option stays available. Auto captions sends the host mic to Dinn while live and unmuted. Screen audio, intros and breaks are excluded. The capture path requires a 48 kHz AudioContext and AudioWorklet.

Dinn processes up to 90 seconds of mono PCM per request using a local English small.en model. It never writes the submitted audio to a file. The browser queues up to four segments in memory. Leave the tab open while the last segment finishes. The creator can open My channel in the same tab. Captions expire after two hours from the last update or when the tab is unloaded. Missing segments are flagged. Review names, omissions and timing against the recording before sharing. Only a separate creator action sends text to 0G, publishes a recap or approves a sale.

## Install on the application host

Railway provisions the model in .dinn-speech during the build and checks inference at startup. For a standalone deployment, use Python 3.11 or 3.12 with venv support. Run the following at build time in the final runtime environment, using a private directory outside the served app files.

```sh
python3 scripts/live/install-captions.py /opt/dinn-speech
```

The installer checks model file digests, runs a silent inference and prints the absolute paths for DINN_CAPTION_PYTHON and DINN_CAPTION_MODEL. Set both variables for the Dinn process and restart it. Keep the same absolute paths across build and runtime. Without the model files or executable the button stays hidden. No cloud speech API key is required.

## Verify before deployment

Run from the repository root with Chrome, Playwright and a short, authorized speech recording in WAV format. Set PLAYWRIGHT_MODULE if Playwright is installed outside this project.

```sh
node --test scripts/live/captions.test.mjs
node --env-file-if-exists=.env scripts/live/captions-browser.mjs /path/to/speech.wav
```

The browser harness uses simulated account ownership on loopback and real audio processing. Also test a signed-in public broadcast before rollout. Check mute, breaks, switching to My channel, editing a flagged line, expiry and deletion. The current worker allows one inference per application process. Check CPU, memory, concurrent streams, request timeouts and A/V drift under production load before enabling at scale.

## Optional 0G comparison

The server offers this only when DINN_CAPTION_COMPARE=1, OG_API_KEY is configured and DINN_CAPTION_COMPARE_OWNER_SHA256 matches the signed-in Studio owner. The server independently checks this on every upload. An unset fingerprint disables comparison. Auto captions alone uses the local worker. Each creator must separately opt in for the current session. Enabling comparison starts a fresh mic buffer. Disabling it excludes unsubmitted audio, including queued clips. A request already sent cannot be recalled. A pause or screen share without mic audio supplies no comparison audio.

The server sends 16 kHz mono WAV to the 0G audio transcription endpoint using whisper-large-v3. This consumes inference credits. No episode identifiers, account information, local transcript or hints are attached. Provider processing is external to Dinn. The local worker supplies timestamps and the editable text. The untimed alternative is available only for review in the same tab. Differences are marked [?]. Review each against the replay before drafting or approving highlights. Neither agreement nor a lack of flagged words proves accuracy.

0G runs in parallel, with a 65 second limit and at most five seconds of extra waiting after local inference. A failed comparison leaves the local captions intact. For an authorized public test recording only, add --compare to the Chrome harness command above. This sends its audio to 0G. Do not supply private recordings without explicit consent.
