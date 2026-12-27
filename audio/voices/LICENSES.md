# Spoken guide voices

Willow, Rowan, June, Atlas and Sage are synthetic. None is a recording or a copy of a real person: each was designed from a written description.

- Made with [Qwen3-TTS](https://github.com/QwenLM/Qwen3-TTS) (VoiceDesign and Base models), both released under the Apache License 2.0.
- 493 clips for each voice, 44.1 kHz mono MP3 at 64 kbit/s. Every clip was checked against its text with a speech recognizer.
- The words are in `services/voiceCatalog.ts`. To record again, see `scripts/voice/README.md`.
