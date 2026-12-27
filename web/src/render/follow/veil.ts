// A soft cut (M9 part 9): the last picture stays over the scene and dissolves while the new one goes on under it.
export class Veil {
  private readonly c = document.createElement('canvas');
  private from = 0;
  private left = 0;
  private hold = 0;

  constructor(private readonly scene: HTMLCanvasElement) {
    this.c.className = 'veil';
    this.c.setAttribute('aria-hidden', 'true');
    this.c.style.display = 'none';
    scene.after(this.c);
  }

  /** Keeps the picture just drawn; call it in the same task as the drawing. It dissolves over `s` seconds. */
  keep(s: number, hold = 0.25): void {
    const { scene, c } = this;
    // (half the size is enough for a picture that goes)
    [c.width, c.height] = [Math.ceil(scene.width / 2), Math.ceil(scene.height / 2)];
    const g = c.getContext('2d', { alpha: false });
    if (!g) return;
    g.drawImage(scene, 0, 0, c.width, c.height);
    c.style.opacity = '1';
    c.style.display = 'block';
    this.from = this.left = s;
    this.hold = hold;
  }

  get on(): boolean {
    return this.left > 0;
  }

  update(dt: number): void {
    if (this.left <= 0) return;
    if (this.hold > 0) return void (this.hold -= dt);
    this.left = Math.max(0, this.left - dt);
    const u = this.left / this.from;
    this.c.style.opacity = String(u * u * (3 - 2 * u));
    if (!this.left) this.c.style.display = 'none';
  }

  dispose(): void {
    this.c.remove();
  }
}
