/**
 * Lightweight funnel analytics for All Here.
 * Sends anonymous retention & game-popularity events to Supabase (`app_events`)
 * via /api/room when online, and exposes a sink hook for custom/test sinks.
 */
import { eventCall } from '../online/client';

export type AnalyticsEvent =
  | 'screen_view'
  | 'game_open'
  | 'game_start'
  | 'game_win'
  | 'daily_complete'
  | 'room_create'
  | 'room_join'
  | 'group_create'
  | 'group_join';

type Sink = (event: AnalyticsEvent, props?: Record<string, string | number | boolean>) => void;

let sink: Sink | null = null;

export function setAnalyticsSink(next: Sink | null): void {
  sink = next;
}

export function track(event: AnalyticsEvent, props?: Record<string, string | number | boolean>): void {
  try {
    sink?.(event, props);
    void eventCall({ action: 'event', event, props });
  } catch {
    /* analytics must never break gameplay */
  }
}
