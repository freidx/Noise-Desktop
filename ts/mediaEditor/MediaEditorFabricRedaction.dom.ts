// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { fabric } from 'fabric';

export type RedactionShape = 'box' | 'oval';

// Only ever solid and fully opaque. Pixelating or blurring can sometimes be
// undone (e.g. Depix on pixelated text), so they're deliberately not offered.
const OPAQUE = {
  fill: '#000',
  opacity: 1,
  globalCompositeOperation: 'source-over',
  stroke: undefined,
  strokeWidth: 0,
} as const;

export class MediaEditorFabricRedaction extends fabric.Rect {
  redactionShape: RedactionShape;

  constructor(
    options: fabric.IRectOptions & { redactionShape?: RedactionShape } = {}
  ) {
    super({
      lockRotation: true,
      lockScalingFlip: true,
      objectCaching: false,
      ...options,
      ...OPAQUE,
    });
    this.redactionShape = options.redactionShape === 'oval' ? 'oval' : 'box';
    this.setControlVisible('mtr', false);
  }

  override _render(ctx: CanvasRenderingContext2D): void {
    if (this.redactionShape !== 'oval') {
      super._render(ctx);
      return;
    }
    const width = this.width ?? 0;
    const height = this.height ?? 0;
    ctx.beginPath();
    ctx.ellipse(0, 0, width / 2, height / 2, 0, 0, 2 * Math.PI);
    ctx.fillStyle = OPAQUE.fill;
    ctx.fill();
  }

  override toObject(propertiesToInclude: Array<string> = []): unknown {
    return super.toObject(['redactionShape', ...propertiesToInclude]);
  }

  // Fabric passes a callback when loading snapshots and cloning for export
  static override fromObject(
    // oxlint-disable-next-line typescript/no-explicit-any, typescript/explicit-module-boundary-types
    options: any,
    callback?: (_: MediaEditorFabricRedaction) => unknown
  ): MediaEditorFabricRedaction {
    const result = new MediaEditorFabricRedaction(options);
    callback?.(result);
    return result;
  }
}

MediaEditorFabricRedaction.prototype.type = 'MediaEditorFabricRedaction';
MediaEditorFabricRedaction.prototype.borderColor = '#ffffff';
MediaEditorFabricRedaction.prototype.cornerColor = '#ffffff';
MediaEditorFabricRedaction.prototype.cornerStyle = 'circle';
MediaEditorFabricRedaction.prototype.transparentCorners = false;
