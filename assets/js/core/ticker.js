/**
 * A single requestAnimationFrame loop shared by every WebGL scene.
 * Tasks are plain functions that only run while `active`; the loop sleeps
 * when nothing is active or the tab is hidden, and restarts on demand.
 */
export function createTicker() {
  const tasks = new Set();
  let raf = 0;
  let last = 0;
  let running = false;

  function frame(now) {
    raf = 0;
    if (document.hidden) {
      running = false;
      return;
    }
    const dt = last ? Math.min((now - last) / 1000, 0.05) : 1 / 60;
    last = now;
    let anyActive = false;
    for (const task of tasks) {
      if (!task.active) continue;
      anyActive = true;
      try {
        task.fn(dt, now / 1000);
      } catch (error) {
        task.active = false;
        console.error('[field-notes] scene update failed', error);
      }
    }
    if (anyActive) {
      running = true;
      raf = requestAnimationFrame(frame);
    } else {
      running = false;
      last = 0;
    }
  }

  function kick() {
    if (running || document.hidden) return;
    running = true;
    last = 0;
    raf = requestAnimationFrame(frame);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      running = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    } else {
      kick();
    }
  });

  return {
    add(fn) {
      const task = { fn, active: true };
      tasks.add(task);
      kick();
      return {
        setActive(value) {
          const next = Boolean(value);
          if (task.active === next) return;
          task.active = next;
          if (next) kick();
        },
        remove() {
          tasks.delete(task);
        },
      };
    },
  };
}
