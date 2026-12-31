/** Lets an element fill the screen, or gives the screen back. An iPhone lets none. */
export function toggleFullscreen(element: HTMLElement | null) {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void element?.requestFullscreen?.();
}
