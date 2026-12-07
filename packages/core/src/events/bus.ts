import type { AppEvent, EventOf, EventType } from './types';

type Handler<K extends EventType> = (event: EventOf<K>) => void | Promise<void>;
type AnyHandler = (event: AppEvent) => void | Promise<void>;

/** Bus d'événements en mémoire. Un abonné défaillant n'empêche jamais les autres. */
export class EventBus {
  private readonly handlers = new Map<EventType, Set<AnyHandler>>();
  private readonly anyHandlers = new Set<AnyHandler>();

  constructor(private readonly onError: (error: unknown) => void = () => undefined) {}

  on<K extends EventType>(type: K, handler: Handler<K>): () => void {
    const set = this.handlers.get(type) ?? new Set<AnyHandler>();
    set.add(handler as AnyHandler);
    this.handlers.set(type, set);
    return () => void set.delete(handler as AnyHandler);
  }

  onAny(handler: AnyHandler): () => void {
    this.anyHandlers.add(handler);
    return () => void this.anyHandlers.delete(handler);
  }

  async emit(event: AppEvent): Promise<void> {
    const targets = [...(this.handlers.get(event.type) ?? []), ...this.anyHandlers];
    await Promise.all(
      targets.map(async (handler) => {
        try {
          await handler(event);
        } catch (error) {
          this.onError(error);
        }
      }),
    );
  }
}
