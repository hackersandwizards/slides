// Runs in the deck page before its own scripts (stage.ts injects it): time stays real until
// `hold()`, then stands still and moves only with `tick(ms)`, for everything that reads or waits for
// it: rAF, timers, performance.now, Date.now, every CSS and Web Animations API animation, and the
// slide's videos. So a frame shows its moment however long it took to draw.
{
  const real = {
    frame: window.requestAnimationFrame.bind(window),
    cancelFrame: window.cancelAnimationFrame.bind(window),
    timeout: window.setTimeout.bind(window),
    interval: window.setInterval.bind(window),
    clear: window.clearTimeout.bind(window),
    now: performance.now.bind(performance),
    date: Date.now.bind(Date),
  };
  // Above any id the browser hands out, so a real timer set before the hold is still cleared.
  const FIRST_ID = 2 ** 40;
  // The held clock's first moment, ahead of any page's real one and the same in every run, so that
  // no run rounds an animation's progress differently from the next.
  const START = 2 ** 24;
  let held = false;
  let now = 0;
  let dateOffset = 0;
  let nextId = FIRST_ID;
  let frames = new Map();
  const timers = new Map();
  const born = new WeakMap();
  let changed = false;
  let pressed = false;

  const setTimer = ({ run, delay, args, repeat }) => {
    const id = nextId++;
    const wait = Math.max(0, Number(delay) || 0);
    timers.set(id, { run, args, at: now + wait, every: repeat ? Math.max(1, wait) : undefined });
    return id;
  };
  const clear = (id) => (id >= FIRST_ID ? timers.delete(id) : real.clear(id));
  performance.now = () => (held ? now : real.now());
  Date.now = () => (held ? Math.round(now + dateOffset) : real.date());
  window.requestAnimationFrame = (run) => {
    if (!held) return real.frame(run);
    const id = nextId++;
    frames.set(id, run);
    return id;
  };
  window.cancelAnimationFrame = (id) => (id >= FIRST_ID ? frames.delete(id) : real.cancelFrame(id));
  window.setTimeout = (run, delay, ...args) =>
    held ? setTimer({ run, delay, args }) : real.timeout(run, delay, ...args);
  window.setInterval = (run, delay, ...args) =>
    held ? setTimer({ run, delay, args, repeat: true }) : real.interval(run, delay, ...args);
  window.clearTimeout = clear;
  window.clearInterval = clear;

  const observer = new MutationObserver(() => (changed = true));
  const channel = new MessageChannel();
  const turns = [];
  channel.port1.onmessage = () => turns.shift()?.();
  const turn = () =>
    new Promise((resolve) => {
      turns.push(resolve);
      channel.port2.postMessage(0);
    });
  const realFrame = () => new Promise((resolve) => real.frame(resolve));

  // React renders in tasks of its own after a callback: the page has settled once three tasks in a
  // row changed nothing. Returns whether anything did.
  const settle = async () => {
    let any = false;
    for (let quiet = 0; quiet < 3; quiet++) {
      await turn();
      if (!changed) continue;
      changed = false;
      any = true;
      quiet = -1;
    }
    return any;
  };

  const runTimers = () => {
    const due = [...timers].filter(([, timer]) => timer.at <= now);
    for (const [id, timer] of due.sort(([, a], [, b]) => a.at - b.at)) {
      if (!timers.has(id)) continue;
      if (timer.every) timer.at += timer.every;
      else timers.delete(id);
      timer.run(...timer.args);
    }
  };
  const runFrames = () => {
    const due = frames;
    frames = new Map();
    for (const run of due.values()) run(now);
  };

  // An animation counts from the tick that first sees it. At its end it is finished rather than
  // left paused there, so whoever waits for it, such as an exit before the next picture, goes on.
  const runAnimations = () => {
    const run = { moving: false, finished: false };
    for (const animation of document.getAnimations()) {
      if (animation.playState === "finished") continue;
      if (!born.has(animation)) {
        born.set(animation, now);
        animation.pause();
      }
      const age = now - born.get(animation);
      run.moving = true;
      if (age < (animation.effect?.getComputedTiming().endTime ?? 0)) animation.currentTime = age;
      else {
        animation.finish();
        run.finished = true;
      }
    }
    return run;
  };

  // A slide's video starts with the slide and rests on its last frame. The play event tells the
  // player it runs, so it draws its progress line and hides its button.
  const seekVideos = async () => {
    let moved = false;
    for (const video of document.querySelectorAll("video")) {
      if (!born.has(video)) {
        born.set(video, now);
        video.dispatchEvent(new Event("play"));
      }
      const to = Math.min((now - born.get(video)) / 1000, video.duration - 0.05);
      if (!(Math.abs(to - video.currentTime) > 0.001)) continue;
      const seeked = new Promise((resolve) =>
        video.addEventListener("seeked", resolve, { once: true }),
      );
      video.currentTime = to;
      await seeked;
      moved = true;
    }
    return moved;
  };

  window.slidesClock = {
    settle,
    realFrame,
    // Presses the arrow key. True where the slide took it as a step; the one it lets through
    // changes slides.
    press: async () => {
      const event = new KeyboardEvent("keydown", {
        key: "ArrowRight",
        bubbles: true,
        cancelable: true,
      });
      document.body.dispatchEvent(event);
      await settle();
      pressed = true;
      return event.defaultPrevented;
    },
    hold: () => {
      dateOffset = real.date() - START;
      now = START;
      held = true;
      observer.observe(document.documentElement, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true,
      });
    },
    // Moves to `ms` after the hold. True where the page may look different from the tick before.
    tick: async (ms) => {
      now = START + ms;
      runTimers();
      runFrames();
      const videos = await seekVideos();
      // What a press changed has settled before this tick, which would count it as nothing new.
      let dirty = (await settle()) || pressed;
      pressed = false;
      const { moving, finished } = runAnimations();
      // Observers and finish events come with a real frame.
      if (dirty || finished || videos) {
        await realFrame();
        dirty = (await settle()) || dirty;
        runAnimations();
      }
      return dirty || moving || videos;
    },
  };
}
