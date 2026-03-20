import type {
  LongConnectionInboundEnvelope,
  LongConnectionInboundHandler,
  LongConnectionRuntime
} from "./runtime.js";

const noopHandler: LongConnectionInboundHandler = async () => {};

export class InMemoryLongConnectionRuntime implements LongConnectionRuntime {
  private handler: LongConnectionInboundHandler = noopHandler;
  private running = false;

  public setInboundHandler(handler: LongConnectionInboundHandler): void {
    this.handler = handler;
  }

  public async start(): Promise<void> {
    this.running = true;
  }

  public async stop(): Promise<void> {
    this.running = false;
  }

  public async emit(envelope: LongConnectionInboundEnvelope): Promise<void> {
    if (!this.running) {
      throw new Error("Long connection runtime is not running");
    }

    await this.handler(envelope);
  }
}
