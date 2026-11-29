import { useSettings } from '../../state/settingsStore';

/** Sound toggle, in the top bar. */
export function SettingsButtons() {
  const muted = useSettings((s) => s.muted);
  const toggleMute = useSettings((s) => s.toggleMute);

  return (
    <div className="settings">
      <button className="btn btn--glass" onClick={toggleMute} aria-label={muted ? 'Unmute sounds' : 'Mute sounds'} title={muted ? 'Sound off' : 'Sound on'}>
        {muted ? 'Sound: off' : 'Sound: on'}
      </button>
    </div>
  );
}
