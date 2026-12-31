import { ImportWorkouts } from "./import-workouts";
import { OfflineSetting } from "./offline";

export function TrainingSettings({ user }: { user: string }) {
  return (
    <div className="training">
      <OfflineSetting user={user} />
      <ImportWorkouts user={user} />
    </div>
  );
}
