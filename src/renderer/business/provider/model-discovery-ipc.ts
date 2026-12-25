import { Renderer } from "@freelensapp/extensions";
import {
  DISCOVER_MODELS_CHANNEL,
  type DiscoverModelsAnswer,
  type DiscoverModelsRequest,
} from "../../../common/provider/model-discovery";

import type { AIProviders } from "../../../common/provider/ai-models";

/** The renderer's side of the discovery of models (see src/main/provider/model-discovery.ts). */
export class ModelDiscoveryIpc extends Renderer.Ipc {
  /** Never rejects: a failure of the IPC is an error of the answer too. */
  async discoverModels(provider: AIProviders): Promise<DiscoverModelsAnswer> {
    try {
      const request: DiscoverModelsRequest = { provider };
      return (await this.invoke(DISCOVER_MODELS_CHANNEL, request)) as DiscoverModelsAnswer;
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }
}
