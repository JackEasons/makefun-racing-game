// Keyboard and mouse input. Held keys drive the car (steer/throttle/brake/handbrake); one-shot
// presses (pause, reset, mute, confirm) queue as flags the game loop consumes once. Mouse
// clicks are reported with canvas coordinates for the menu hit boxes.

export const ACTION_PAUSE = 1;
export const ACTION_RESET = 2;
export const ACTION_MUTE = 4;
export const ACTION_CONFIRM = 8;

const LEFT = new Set(['ArrowLeft', 'KeyA']);
const RIGHT = new Set(['ArrowRight', 'KeyD']);
const UP = new Set(['ArrowUp', 'KeyW']);
const DOWN = new Set(['ArrowDown', 'KeyS']);
const HANDBRAKE = new Set(['Space']);

export function createInput(canvas) {
  const held = { left: false, right: false, up: false, down: false, handbrake: false };
  let actions = 0;
  let click = null;
  let pointer = { x: -1, y: -1 };

  function canvasPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.clientWidth,
      y: ((event.clientY - rect.top) / rect.height) * canvas.clientHeight,
    };
  }

  window.addEventListener('keydown', (event) => {
    if (LEFT.has(event.code)) held.left = true;
    else if (RIGHT.has(event.code)) held.right = true;
    else if (UP.has(event.code)) held.up = true;
    else if (DOWN.has(event.code)) held.down = true;
    else if (HANDBRAKE.has(event.code)) held.handbrake = true;
    else if (event.code === 'KeyP' || event.code === 'Escape') { if (!event.repeat) actions |= ACTION_PAUSE; }
    else if (event.code === 'KeyR') { if (!event.repeat) actions |= ACTION_RESET; }
    else if (event.code === 'KeyM') { if (!event.repeat) actions |= ACTION_MUTE; }
    else if (event.code === 'Enter') { if (!event.repeat) actions |= ACTION_CONFIRM; }
    else return;
    event.preventDefault();
  });
  window.addEventListener('keyup', (event) => {
    if (LEFT.has(event.code)) held.left = false;
    else if (RIGHT.has(event.code)) held.right = false;
    else if (UP.has(event.code)) held.up = false;
    else if (DOWN.has(event.code)) held.down = false;
    else if (HANDBRAKE.has(event.code)) held.handbrake = false;
  });
  // A key released while the tab is hidden never sends keyup: let go of everything on blur.
  window.addEventListener('blur', () => {
    held.left = held.right = held.up = held.down = held.handbrake = false;
  });
  canvas.addEventListener('pointerdown', (event) => {
    click = canvasPoint(event);
    actions |= ACTION_CONFIRM;
  });
  canvas.addEventListener('pointermove', (event) => { pointer = canvasPoint(event); });

  return {
    /** Write the player's control inputs onto their car for this step. */
    applyToCar(car) {
      car.steer = (held.right ? 1 : 0) - (held.left ? 1 : 0);
      car.throttle = held.up ? 1 : 0;
      car.brake = held.down ? 1 : 0;
      car.handbrake = held.handbrake;
    },
    /** One-shot presses since the last call, as ACTION_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
    /** The latest click in CSS pixels (consumed once), or null. */
    takeClick() {
      const taken = click;
      click = null;
      return taken;
    },
    pointer() { return pointer; },
  };
}

/** True when point (x,y) lies inside a menu hit box. */
export function hitTest(box, x, y) {
  return x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
}
