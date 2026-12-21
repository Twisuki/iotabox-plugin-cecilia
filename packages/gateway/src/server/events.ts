import type { GatewayEventChannel } from "@iotabox-plugin-cecilia/shared"

export type EventListener = (channel: GatewayEventChannel, frame: unknown) => void

export class EventBus {
  private readonly listeners = new Set<EventListener>()

  subscribe(listener: EventListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  emit(channel: GatewayEventChannel, frame: unknown): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(channel, frame)
      }
      catch {
        // Event delivery failures must not break the gateway.
      }
    }
  }
}
