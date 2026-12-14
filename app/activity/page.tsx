import { ActivityReplay } from './replay';
import { activityStatus, watchPolicy } from '../../src/shared/activity.ts';
import styles from './activity.module.css';

export const metadata = {
  title: 'Agent Activity — FOXY AUTOPSY',
  description: 'Replay a synthetic PumpSwap watch and inspect why the agent investigated or held back.',
};

export default function ActivityPage() {
  return (
    <div className={styles.workspace}>
      <header className={styles.intro}>
        <div>
          <div className={styles.eyebrow}>PumpSwap &nbsp; / &nbsp; Method 1.5.0 &nbsp; / &nbsp; Policy {watchPolicy}</div>
          <h1>Agent Activity</h1>
        </div>
        <div className={styles.live}>
          <strong>Live watch {activityStatus.enabled ? 'enabled' : 'disabled'}</strong>
          <span>{activityStatus.freshness} · Operational records stay private</span>
        </div>
      </header>
      <ActivityReplay />
    </div>
  );
}
