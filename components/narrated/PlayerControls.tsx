import type { ReactNode } from "react";
import CaptionsIcon from "lucide-react/icons/captions";
import ChevronLeft from "lucide-react/icons/chevron-left";
import ChevronRight from "lucide-react/icons/chevron-right";
import Link from "lucide-react/icons/link";
import Maximize from "lucide-react/icons/maximize";
import Pause from "lucide-react/icons/pause";
import Play from "lucide-react/icons/play";
import RotateCcw from "lucide-react/icons/rotate-ccw";
import RotateCw from "lucide-react/icons/rotate-cw";
import Volume2 from "lucide-react/icons/volume-2";
import VolumeX from "lucide-react/icons/volume-x";
import { type NarratedPlayer, type PlayerState, RATES } from "../../lib/narrated-player";
import type { PlayerAction } from "../../lib/narrated-text";
import { useMounted } from "../../lib/use-mounted";
import { PlayerTime } from "./PlayerRange";

export type PlayerList = "contents" | "transcript";
export type PlayerActions = Record<PlayerAction, () => void>;

/** Ten seconds, inside the circling arrow. */
const TEN = (
  <text x="12" y="15.2">
    10
  </text>
);
const SOLID = { fill: "currentColor", strokeWidth: 0 };

/** One control with its tooltip, which names its key. `word` stands beside the icon where the icon
 *  alone leaves a question. */
function Control({
  id,
  name,
  hint,
  word,
  children,
  ...button
}: {
  id: string;
  name: string;
  hint: string;
  word?: string;
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  "aria-pressed"?: boolean;
  "data-number"?: boolean;
  "data-on"?: "picture";
}) {
  return (
    <>
      <button
        type="button"
        className="hw-icon-button"
        data-variant={button["data-on"] ? undefined : "quiet"}
        data-text={word ? true : undefined}
        aria-label={word ? undefined : name}
        aria-describedby={`narrated-${id}`}
        {...button}
      >
        {children}
        {word}
      </button>
      <Tooltip id={id}>
        {name} ({hint})
      </Tooltip>
    </>
  );
}

const Tooltip = ({ id, children }: { id: string; children: ReactNode }) => (
  <span id={`narrated-${id}`} role="tooltip" popover="manual" className="hw-tooltip">
    {children}
  </span>
);

function Transport({ state, actions }: { state: PlayerState; actions: PlayerActions }) {
  const { playing, ended } = state;
  const name = playing ? "Pause" : ended ? "Watch again" : "Play";
  return (
    <div className="hw-player-group">
      <Control id="back" name="Back 10 seconds" hint="J" data-number onClick={actions.back}>
        <RotateCcw>{TEN}</RotateCcw>
      </Control>
      <Control id="play" name={name} hint="Space" data-on="picture" onClick={actions.toggle}>
        {playing ? <Pause {...SOLID} /> : ended ? <RotateCcw /> : <Play {...SOLID} />}
      </Control>
      <Control
        id="forward"
        name="Forward 10 seconds"
        hint="L"
        data-number
        disabled={ended}
        onClick={actions.forward}
      >
        <RotateCw>{TEN}</RotateCw>
      </Control>
    </div>
  );
}

function Speed({ player, rate }: { player: NarratedPlayer; rate: number }) {
  return (
    <>
      <button
        type="button"
        className="hw-icon-button"
        data-variant="quiet"
        data-text
        popoverTarget="narrated-speed"
        aria-haspopup="menu"
        aria-expanded="false"
        aria-label={`Speed: ${rate}×`}
      >
        {rate}×
      </button>
      <div id="narrated-speed" popover="auto" role="menu" className="hw-menu" aria-label="Speed">
        {RATES.map((value) => (
          <button
            key={value}
            type="button"
            role="menuitemradio"
            aria-checked={value === rate}
            className="hw-menu-item"
            onClick={() => player.setRate(value)}
          >
            {value}×
          </button>
        ))}
      </div>
    </>
  );
}

/** The slides, with the narration's own count. */
function SlideSteps({
  state,
  total,
  actions,
}: {
  state: PlayerState;
  total: number;
  actions: PlayerActions;
}) {
  return (
    <div className="hw-carousel-controls" role="group" aria-label="Slides">
      <div className="hw-carousel-tray">
        <button
          type="button"
          aria-label="Previous slide"
          aria-describedby="narrated-previous"
          onClick={actions.previous}
        >
          <ChevronLeft />
        </button>
        <Tooltip id="previous">Previous slide (Left arrow)</Tooltip>
        <span className="hw-carousel-count">
          {state.slide + 1} / {total}
        </span>
        <button
          type="button"
          aria-label="Next slide"
          aria-describedby="narrated-next"
          disabled={state.ended}
          onClick={actions.next}
        >
          <ChevronRight />
        </button>
        <Tooltip id="next">Next slide (Right arrow)</Tooltip>
      </div>
    </div>
  );
}

const LISTS: Record<PlayerList, string> = { contents: "Contents", transcript: "Transcript" };

function Tools({ player, state, actions }: Omit<Props, "open" | "onList">) {
  // An iPhone lets no page fill the screen.
  const fullscreen = !useMounted() || document.fullscreenEnabled;
  return (
    <div className="hw-player-group" data-group="tools">
      <Speed player={player} rate={state.rate} />
      <Control
        id="captions"
        name="Captions on or off"
        hint="C"
        word="Captions"
        aria-pressed={state.captions}
        onClick={actions.captions}
      >
        <CaptionsIcon />
      </Control>
      <Control id="mute" name={state.muted ? "Unmute" : "Mute"} hint="M" onClick={actions.mute}>
        {state.muted ? <VolumeX /> : <Volume2 />}
      </Control>
      <Control id="copy" name="Copy link to this moment" hint="S" onClick={actions.copy}>
        <Link />
      </Control>
      {fullscreen && (
        <Control id="full" name="Full screen" hint="F" onClick={actions.full}>
          <Maximize />
        </Control>
      )}
    </div>
  );
}

interface Props {
  player: NarratedPlayer;
  state: PlayerState;
  actions: PlayerActions;
  /** The lists on show. */
  open: PlayerList[];
  onList: (list: PlayerList) => void;
}

/** The row of controls under the seek bar. */
export function PlayerControls({ player, state, actions, open, onList }: Props) {
  return (
    <div className="hw-player-controls">
      <Transport state={state} actions={actions} />
      <PlayerTime player={player} />
      <SlideSteps state={state} total={player.deck.slides.length} actions={actions} />
      <Tools player={player} state={state} actions={actions} />
      <div className="hw-player-group" data-group="lists">
        {(["contents", "transcript"] as const).map((list) => (
          <button
            key={list}
            type="button"
            className="hw-icon-button"
            data-variant="quiet"
            data-text
            aria-pressed={open.includes(list)}
            onClick={() => onList(list)}
          >
            {LISTS[list]}
          </button>
        ))}
      </div>
    </div>
  );
}
