/**
 * Interchangeable Realtime Transport Adapter for CMP Connect.
 * Production default on Hostinger Business shared/Node hosting uses visibility-aware
 * controlled HTTP polling backed by persistent database storage.
 * Can be swapped cleanly for SSE, WebSockets, Ably, or Pusher without modifying UI components.
 */

export interface RealtimeSubscription {
  unsubscribe: () => void;
}

export interface RealtimeAdapter {
  readonly transportName: string;
  subscribe(onTick: () => void | Promise<void>, intervalMs?: number): RealtimeSubscription;
}

export class VisibilityPollingAdapter implements RealtimeAdapter {
  readonly transportName = 'http-polling';

  subscribe(onTick: () => void | Promise<void>, intervalMs = 5000): RealtimeSubscription {
    let active = true;
    let inFlight = false;

    const run = async () => {
      if (!active || inFlight) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      inFlight = true;
      try {
        await onTick();
      } catch {
        // Ignore transient network errors; next interval retries cleanly
      } finally {
        inFlight = false;
      }
    };

    const timer = window.setInterval(run, intervalMs);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void run();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return {
      unsubscribe: () => {
        active = false;
        window.clearInterval(timer);
        document.removeEventListener('visibilitychange', onVisibility);
      },
    };
  }
}

export const defaultRealtimeAdapter: RealtimeAdapter = new VisibilityPollingAdapter();
