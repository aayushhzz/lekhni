// K06 §1. Cloud provider stub. No provider is chosen (docs/speech-measurement.md), so this never calls a
// network and never reads a key. It takes no key parameter on purpose. The service keeps it off by default.
import { SpeechError, type SpeechProvider, type Transcript } from "./types";

export class CloudSpeechStub implements SpeechProvider {
  readonly name = "cloud-stub";

  async transcribe(): Promise<Transcript> {
    throw new SpeechError("disabled", "cloud speech is not configured");
  }
}
