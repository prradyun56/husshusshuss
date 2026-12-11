// Saving pace for one goal, worked out from its ledger entries (amounts in paise).
export type PaceEntry = { amount: number; time: string };

export type Pace = {
  perDay: number | null; // average net paise saved per day; null when nothing has been saved recently
  daysToGoal: number | null; // days until the target at the current pace
  finishDate: Date | null;
  daysLeft: number; // days until the deadline, 0 when it has passed
  neededPerDay: number | null; // paise per day needed to reach the target by the deadline
  onTrack: boolean;
};

const DAY = 86_400_000;

export function pace(entries: PaceEntry[], target: number, saved: number, deadline: Date, now: Date): Pace {
  const remaining = Math.max(0, target - saved);
  const daysLeft = Math.max(0, Math.ceil((deadline.getTime() - now.getTime()) / DAY));
  const neededPerDay = remaining > 0 && daysLeft > 0 ? remaining / daysLeft : null;
  if (remaining === 0) {
    return { perDay: null, daysToGoal: 0, finishDate: now, daysLeft, neededPerDay: null, onTrack: true };
  }
  const times = entries.map((e) => new Date(e.time).getTime()).filter((t) => !Number.isNaN(t));
  if (times.length === 0) {
    return { perDay: null, daysToGoal: null, finishDate: null, daysLeft, neededPerDay, onTrack: false };
  }
  // Look at the last 30 days, or since the first saving if the goal is younger, but never less than a week,
  // so one early round-up does not promise an unrealistic finish date.
  const age = (now.getTime() - Math.min(...times)) / DAY;
  const window = Math.min(30, Math.max(7, age));
  const since = now.getTime() - window * DAY;
  const net = entries.reduce((sum, e) => (new Date(e.time).getTime() >= since ? sum + e.amount : sum), 0);
  const perDay = net > 0 ? net / window : null;
  if (perDay === null) {
    return { perDay: null, daysToGoal: null, finishDate: null, daysLeft, neededPerDay, onTrack: false };
  }
  const daysToGoal = Math.ceil(remaining / perDay);
  return {
    perDay,
    daysToGoal,
    finishDate: new Date(now.getTime() + daysToGoal * DAY),
    daysLeft,
    neededPerDay,
    onTrack: daysToGoal <= daysLeft,
  };
}
