# Scene and preview budgets

The editor deliberately handles explanatory models made from a small number of
shapes. Its limits are admission checks, not a promise of a particular frame rate
on every GPU.

- Shared scenes: at most 64 objects, 56 KiB of serialized scene data, four parent
  levels, and a bounded product of ancestor scales. Each primitive has fixed
  subdivisions. The largest 64-sphere scene has 33,792 triangles.
- Local GLB: at most 8 MiB input, 256 KiB JSON, 128 nodes, 64 draw primitives,
  50,000 instanced triangles and 100,000 instanced position vertices. The preview
  accepts one self-contained static scene, without textures or extensions.
  Counts, hierarchy and buffer bounds are checked before the loader runs;
  geometry values and world bounds are checked before displaying the result.
- The renderer caps pixel ratio at 1.5, omits shadows and renders only after
  changes, including camera damping. Scene replacement disposes geometries and
  materials. Closing the renderer releases controls, observers and its context.

## Reproduce

Use the host checkout specified by `host.lock.json` and installed Playwright:

```sh
node templates/build.mjs scene-3d
MYCO_HOST_ROOT=/path/to/locked-host node templates/scene-3d.ui-test.mjs
```

The browser suite uses Chromium SwiftShader with a 1280 x 900 CSS viewport and a
2x screenshot device scale. The renderer still applies its own 1.5 pixel-ratio
cap. Its reference results are written to the ignored
`templates/scene-3d-shots/performance.json` and `glb-performance.json` files.
The test orbits the camera with real mouse events, confirms that frames actually
render, measures frame intervals, and waits for damping to settle before checking
that idle GPU drawing stops. It also previews 62 instances of an original
800-triangle grid (49,600 triangles) and rejects 63 instances (50,400 triangles).

The initial reference for the maximum shared scene was 65 draw calls,
33,792 triangles, a 50.0 ms median frame interval and an 83.4 ms p95 interval.
Those software-renderer numbers vary with host load and are not CI speed gates.
CI asserts the admitted object/triangle/draw budgets, actual interactive
rendering, idle behavior and rejection of oversized input. WebGL2 unavailable or
lost is an explicit read-only fallback, not a blank or simulated 3D view.
