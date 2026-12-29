"use client";

import { useEffect, useRef, useState } from "react";
import { cx } from "@/lib/cx";

type Props = {
  /** The normalised mesh made when the file was analysed. */
  meshId: string | null;
  size: [number, number, number];
  /** Usable build volume of the chosen printer, in millimetres. */
  bed?: [number, number, number] | null;
  colour?: string;
  /** While the slicer works, the part is drawn from the bed up. It is an activity sign, not a progress figure. */
  slicing?: boolean;
  label: string;
  className?: string;
};
type Scene = { paint(hex: string): void; bed(v: [number, number, number] | null): void; slicing(on: boolean): void; frame(whole: boolean): void; turn(az: number, el: number): void; stop(): void };

/** The customer's own part, standing on a bed drawn to scale. Turn it by dragging or with the arrow keys. */
export function Viewer({ meshId, size, bed = null, colour = "#ffc800", slicing = false, label, className }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<Scene | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [whole, setWhole] = useState(false);
  const now = useRef({ bed, colour, slicing });
  useEffect(() => { now.current = { bed, colour, slicing }; });

  useEffect(() => {
    if (!meshId || !host.current) return;
    const el = host.current;
    let gone = false;
    setState("loading");
    // Drawing in 3D takes more code than the rest of the page together. On a phone the part is far down, and most people never get there.
    const near = new IntersectionObserver(([at]) => {
      if (!at.isIntersecting) return;
      near.disconnect();
      build(el, meshId, size).then((s) => {
        if (gone) return s.stop();
        scene.current = s;
        s.bed(now.current.bed);
        s.paint(now.current.colour);
        s.slicing(now.current.slicing);
        setState("ready");
      }, () => !gone && setState("failed"));
    }, { rootMargin: "50% 0px" });
    near.observe(el);
    return () => { gone = true; near.disconnect(); scene.current?.stop(); scene.current = null; };
    // The mesh decides everything about the scene. Size always arrives with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meshId]);
  useEffect(() => scene.current?.paint(colour), [colour]);
  useEffect(() => scene.current?.slicing(slicing), [slicing]);
  const [bx, by, bz] = bed ?? [0, 0, 0];
  useEffect(() => scene.current?.bed(bx ? [bx, by, bz] : null), [bx, by, bz]);

  return (
    <div className={cx("relative overflow-hidden bg-bed", className)}>
      <div
        ref={host} role="img" aria-label={label} tabIndex={state === "ready" ? 0 : -1} className="absolute inset-0 cursor-grab touch-pan-y active:cursor-grabbing focus-visible:outline-offset-[-3px]"
        onKeyDown={(e) => {
          const d = ({ ArrowLeft: [-15, 0], ArrowRight: [15, 0], ArrowUp: [0, 10], ArrowDown: [0, -10] } as Record<string, [number, number]>)[e.key];
          if (d) { e.preventDefault(); scene.current?.turn(...d); }
        }}
      />
      {state !== "ready" && <p className="pointer-events-none absolute inset-0 grid place-items-center px-6 text-center text-sm text-ash" role="status">{!meshId ? "Reading your file" : state === "failed" ? "The 3D preview did not load. Your price is not affected." : "Loading the preview"}</p>}
      {state === "ready" && bed && (
        <button type="button" className="btn btn-sm btn-plain absolute right-3 bottom-3" onClick={() => { scene.current?.frame(!whole); setWhole(!whole); }}>{whole ? "Closer" : "Show on the printer"}</button>
      )}
    </div>
  );
}

async function build(el: HTMLElement, meshId: string, size: [number, number, number]): Promise<Scene> {
  const [T, { STLLoader }, { OrbitControls }] = await Promise.all([import("three"), import("three/addons/loaders/STLLoader.js"), import("three/addons/controls/OrbitControls.js")]);
  const reply = await fetch(`/api/files/${meshId}`);
  if (!reply.ok) throw new Error("mesh");
  const geometry = new STLLoader().parse(await reply.arrayBuffer());
  geometry.computeBoundingBox();
  const b = geometry.boundingBox!;
  geometry.translate(-(b.min.x + b.max.x) / 2, -(b.min.y + b.max.y) / 2, -b.min.z);
  geometry.computeVertexNormals();

  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.localClippingEnabled = true;
  renderer.toneMapping = T.NoToneMapping;
  renderer.domElement.style.cssText = "display:block;width:100%;height:100%;touch-action:pan-y";
  el.append(renderer.domElement);

  const world = new T.Scene();
  const reach = Math.max(...size, 1), radius = Math.hypot(...size) / 2;
  const camera = new T.PerspectiveCamera(30, 1, reach / 50, reach * 60 + 4000);
  camera.up.set(0, 0, 1);
  world.add(new T.HemisphereLight("#ffffff", "#b9bcc0", 2.1));
  const sun = new T.DirectionalLight("#ffffff", 2.4);
  sun.position.set(-reach * 1.4, -reach * 1.8, reach * 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 5;
  sun.shadow.normalBias = reach / 400;
  Object.assign(sun.shadow.camera, { left: -reach * 1.5, right: reach * 1.5, top: reach * 1.5, bottom: -reach * 1.5, near: 0.1, far: reach * 8 });
  world.add(sun);

  const cut = new T.Plane(new T.Vector3(0, 0, -1), size[2]);
  const skin = new T.MeshStandardMaterial({ roughness: 0.62, metalness: 0, side: T.DoubleSide, clippingPlanes: [], clipShadows: true });
  // Faint layer lines, 0.2 mm apart, fading out before they are finer than the screen can show.
  skin.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying float vLayer;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvLayer = position.z;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vLayer;").replace("#include <color_fragment>", "#include <color_fragment>\nfloat l = vLayer / 0.2; float w = fwidth(l); diffuseColor.rgb *= 1.0 - 0.16 * smoothstep(0.55, 0.1, w) * (0.5 + 0.5 * cos(6.2831853 * l));");
  };
  const part = new T.Mesh(geometry, skin);
  part.castShadow = part.receiveShadow = true;
  const ghost = new T.Mesh(geometry, new T.MeshBasicMaterial({ color: "#000000", transparent: true, opacity: 0.06, depthWrite: false }));
  ghost.visible = false;
  world.add(part, ghost);

  const plate = new T.Group();
  world.add(plate);
  const line = (points: number[], colour: string, opacity = 1) => new T.LineSegments(new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute(points, 3)), new T.LineBasicMaterial({ color: colour, transparent: opacity < 1, opacity }));

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.enableZoom = false;
  controls.maxPolarAngle = Math.PI / 2 - 0.02;
  controls.minPolarAngle = 0.05;
  renderer.domElement.style.touchAction = "pan-y";

  let printer: [number, number, number] | null = null, wide = false, raf = 0, dead = false, started = 0;
  const draw = () => { if (!dead) renderer.render(world, camera); };
  const place = (keep = false) => {
    const target = new T.Vector3(0, 0, wide && printer ? printer[2] * 0.36 : size[2] * 0.46);
    const span = wide && printer ? Math.hypot(...printer) / 2 : radius;
    const tall = Math.min(1, camera.aspect);
    const away = (span * 1.12) / Math.sin((camera.fov * Math.PI) / 360) / tall;
    const from = keep ? camera.position.clone().sub(controls.target).normalize() : new T.Vector3(-0.62, -1, 0.66).normalize();
    controls.target.copy(target);
    camera.position.copy(target).addScaledVector(from, away);
    controls.update();
    draw();
  };
  const fit = new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = el;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    place(true);
  });
  controls.addEventListener("change", draw);
  renderer.setSize(el.clientWidth || 1, el.clientHeight || 1, false);
  camera.aspect = (el.clientWidth || 1) / (el.clientHeight || 1);
  camera.updateProjectionMatrix();
  place();
  fit.observe(el);

  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const rise = (t: number) => {
    started ||= t;
    const k = ((t - started) % 5200) / 5200;
    cut.constant = size[2] * Math.min(1, k * 1.15) + 0.01;
    draw();
    raf = requestAnimationFrame(rise);
  };
  return {
    paint(hex) { skin.color.set(hex); draw(); },
    bed(v) {
      printer = v;
      plate.clear();
      const [x, y, z] = v ?? [Math.max(size[0], size[1]) * 2.4, Math.max(size[0], size[1]) * 2.4, 0];
      const surface = new T.Mesh(new T.PlaneGeometry(x, y), new T.ShadowMaterial({ opacity: 0.2 }));
      surface.receiveShadow = true;
      surface.position.z = 0;
      const tile = new T.Mesh(new T.PlaneGeometry(x, y), new T.MeshBasicMaterial({ color: "#e4e6e7" }));
      tile.position.z = -0.05;
      const fine: number[] = [], bold: number[] = [];
      for (let i = -Math.floor(x / 20) * 10; i <= x / 2; i += 10) (i % 50 ? fine : bold).push(i, -y / 2, 0, i, y / 2, 0);
      for (let j = -Math.floor(y / 20) * 10; j <= y / 2; j += 10) (j % 50 ? fine : bold).push(-x / 2, j, 0, x / 2, j, 0);
      plate.add(tile, line(fine, "#c5c9cc"), line(bold, "#a3a8ac"), surface);
      if (z) {
        const e = new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry(x, y, z)), new T.LineBasicMaterial({ color: "#565b60", transparent: true, opacity: 0.55 }));
        e.position.z = z / 2;
        plate.add(e);
      }
      place(true);
    },
    slicing(on) {
      cancelAnimationFrame(raf);
      started = 0;
      ghost.visible = on;
      skin.clippingPlanes = on ? [cut] : [];
      skin.needsUpdate = true;
      if (on && !still) raf = requestAnimationFrame(rise);
      else { cut.constant = on ? size[2] * 0.6 : size[2] + 1; draw(); }
    },
    frame(on) { wide = on; place(true); },
    turn(az, up) {
      const s = new T.Spherical().setFromVector3(camera.position.clone().sub(controls.target).applyAxisAngle(new T.Vector3(1, 0, 0), -Math.PI / 2));
      s.theta += (az * Math.PI) / 180;
      s.phi = Math.min(Math.PI / 2 - 0.02, Math.max(0.05, s.phi - (up * Math.PI) / 180));
      camera.position.copy(controls.target).add(new T.Vector3().setFromSpherical(s).applyAxisAngle(new T.Vector3(1, 0, 0), Math.PI / 2));
      controls.update();
      draw();
    },
    stop() {
      dead = true;
      cancelAnimationFrame(raf);
      fit.disconnect();
      controls.dispose();
      geometry.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
