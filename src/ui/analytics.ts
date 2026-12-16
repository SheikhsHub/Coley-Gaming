/**
 * Lightweight funnel analytics buffer for All Here.
 * Records core retention & virality events locally and exposes a clean sink
 * hook for PostHog / TelemetryDeck once keys are configured.
 */
export type AnalyticsEvent =
  | 'screen_view'
  | 'game_open'
  | 'game_start'
  | 'game_win'
  | 'room_create'
  | 'room_join';

type Sink = (event: AnalyticsEvent, props?: Record<string, string | number | boolean>) => void;

let sink: Sink | null = null;

export function setAnalyticsSink(next: Sink | null): void {
  sink = next;
}

export function track(event: AnalyticsEvent, props?: Record<string, string | number | boolean>): void {
  try {
    sink?.(event, props);
  } catch {
    /* analytics must never break gameplay */
  }
}
