'use client';

import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Crosshair,
  Expand,
  Maximize2,
  Minimize2,
  RotateCcw,
  Search,
  Share2,
  Table,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { CopyableIdentifier, SyntheticEvidence } from './ForensicBadges.tsx';
import { useDialogInteraction } from './useDialogInteraction.ts';
import { edgeLabel, evidenceCitationLabel, truncateAddress, walletRoleLabel } from '../lib/format.ts';
import type { Edge, EvidenceItem, WalletNode, WalletRole } from '../shared/contract.ts';

type PositionedNode = {
  node: WalletNode;
  x: number;
  y: number;
  isConnected: boolean;
  degree: number;
  priority: number;
};

type LayoutResult = {
  positioned: PositionedNode[];
  bounds: { minX: number; maxX: number; minY: number; maxY: number; width: number; height: number; cx: number; cy: number };
  dividerX: number | null;
  unlinkedCenterX: number | null;
  unlinkedTopY: number | null;
};

type EdgeVisual = {
  index: number;
  edge: Edge;
  from: PositionedNode;
  to: PositionedNode;
  path: string;
  labelX: number;
  labelY: number;
};

type Camera = {
  x: number;
  y: number;
  zoom: number;
};

function edgeColor(kind: Edge['kind']): string {
  switch (kind) {
    case 'deposited_to_creator_in_tx':
      return '#22d3ee';
    case 'cosigned_with_creator':
      return '#a78bfa';
    case 'appears_in_multiple_deposit_txs':
      return '#34d399';
    case 'same_slot_as':
      return '#94a3b8';
  }
}

function edgeDash(kind: Edge['kind']): string | undefined {
  switch (kind) {
    case 'deposited_to_creator_in_tx':
    case 'cosigned_with_creator':
      return undefined;
    case 'appears_in_multiple_deposit_txs':
      return '7 4';
    case 'same_slot_as':
      return '2 5';
  }
}

function primaryRoleColor(roles: WalletRole[]): string {
  if (roles.includes('creator_address')) return '#8b5cf6';
  if (roles.includes('creator_linked_deposit_wallet')) return '#22d3ee';
  if (roles.includes('high_pnl_trader')) return '#34d399';
  return '#94a3b8';
}

function primaryRoleTag(roles: WalletRole[]): string {
  if (roles.includes('creator_address')) return 'CREATOR';
  if (roles.includes('creator_linked_deposit_wallet') && roles.includes('high_pnl_trader')) return 'DEP+PNL';
  if (roles.includes('creator_linked_deposit_wallet')) return 'SENDER';
  if (roles.includes('high_pnl_trader')) return 'TRADER';
  return 'EARLY';
}

/**
 * Deterministic multi-tier radial + force-relaxed layout that scales cleanly
 * from 2 nodes to 61+ nodes / 198+ edges without inventing ownership clusters.
 */
function computeLayout(nodes: WalletNode[], edges: Edge[]): LayoutResult {
  const degreeMap = new Map<string, number>();
  const connectedSet = new Set<string>();
  for (const edge of edges) {
    connectedSet.add(edge.from);
    connectedSet.add(edge.to);
    degreeMap.set(edge.from, (degreeMap.get(edge.from) ?? 0) + 1);
    degreeMap.set(edge.to, (degreeMap.get(edge.to) ?? 0) + 1);
  }

  const creatorNode = nodes.find(n => n.roles.includes('creator_address'));
  const nodeScore = (n: WalletNode) => {
    const deg = degreeMap.get(n.address) ?? 0;
    const bonus =
      (n.roles.includes('creator_address') ? 1000 : 0) +
      (n.roles.includes('creator_linked_deposit_wallet') && n.roles.includes('high_pnl_trader') ? 40 : 0) +
      (n.roles.includes('high_pnl_trader') ? 15 : 0);
    return deg * 4 + bonus;
  };

  const connectedOthers = nodes
    .filter(n => n.address !== creatorNode?.address && connectedSet.has(n.address))
    .sort((a, b) => nodeScore(b) - nodeScore(a) || a.address.localeCompare(b.address));

  const unlinked = nodes
    .filter(n => n.address !== creatorNode?.address && !connectedSet.has(n.address))
    .sort((a, b) => nodeScore(b) - nodeScore(a) || a.address.localeCompare(b.address));

  const posMap = new Map<string, { x: number; y: number; targetR: number }>();
  if (creatorNode) {
    posMap.set(creatorNode.address, { x: 0, y: 0, targetR: 0 });
  }

  const count = connectedOthers.length;
  if (count <= 14) {
    const radius = Math.max(150, 105 + count * 11);
    connectedOthers.forEach((node, idx) => {
      const angle = (2 * Math.PI * idx) / Math.max(1, count) - Math.PI / 2;
      posMap.set(node.address, {
        x: radius * Math.cos(angle),
        y: radius * Math.sin(angle),
        targetR: radius,
      });
    });
  } else {
    // Tiered concentric rings ordered deterministically by verified structural connectivity
    const innerCount = Math.min(14, Math.max(8, Math.round(count * 0.28)));
    const midCount = count > 34 ? Math.round((count - innerCount) * 0.52) : count - innerCount;
    const outerCount = count - innerCount - midCount;

    const innerR = 210;
    const midR = 375;
    const outerR = 525;

    connectedOthers.forEach((node, idx) => {
      let tierIdx = idx;
      let tierTotal = innerCount;
      let radius = innerR;
      let phase = -Math.PI / 2;
      if (idx >= innerCount + midCount) {
        tierIdx = idx - innerCount - midCount;
        tierTotal = Math.max(1, outerCount);
        radius = outerR;
        phase = -Math.PI / 2 + Math.PI / tierTotal;
      } else if (idx >= innerCount) {
        tierIdx = idx - innerCount;
        tierTotal = Math.max(1, midCount);
        radius = midR;
        phase = -Math.PI / 2 + Math.PI / (tierTotal * 1.5);
      }
      const angle = phase + (2 * Math.PI * tierIdx) / tierTotal;
      posMap.set(node.address, {
        x: radius * Math.cos(angle),
        y: radius * Math.sin(angle),
        targetR: radius,
      });
    });

    // Deterministic force-relaxation pass to prevent overlaps & relax edge crossings
    const peerEdges = edges.filter(e => e.from !== creatorNode?.address && e.to !== creatorNode?.address);
    const minSep = 86;
    for (let iter = 0; iter < 42; iter++) {
      const forces = new Map<string, { fx: number; fy: number }>();
      for (const n of connectedOthers) forces.set(n.address, { fx: 0, fy: 0 });

      for (let i = 0; i < connectedOthers.length; i++) {
        const aNode = connectedOthers[i];
        const aPos = posMap.get(aNode.address)!;
        for (let j = i + 1; j < connectedOthers.length; j++) {
          const bNode = connectedOthers[j];
          const bPos = posMap.get(bNode.address)!;
          const dx = aPos.x - bPos.x;
          const dy = aPos.y - bPos.y;
          const dist = Math.hypot(dx, dy) || 0.5;
          if (dist < minSep) {
            const push = ((minSep - dist) / minSep) * 14;
            const ux = dx / dist;
            const uy = dy / dist;
            forces.get(aNode.address)!.fx += ux * push;
            forces.get(aNode.address)!.fy += uy * push;
            forces.get(bNode.address)!.fx -= ux * push;
            forces.get(bNode.address)!.fy -= uy * push;
          }
        }
      }

      for (const e of peerEdges) {
        const aPos = posMap.get(e.from);
        const bPos = posMap.get(e.to);
        if (!aPos || !bPos) continue;
        const dx = bPos.x - aPos.x;
        const dy = bPos.y - aPos.y;
        const dist = Math.hypot(dx, dy) || 1;
        const pull = (dist - 140) * 0.035;
        const fa = forces.get(e.from);
        const fb = forces.get(e.to);
        if (fa) {
          fa.fx += (dx / dist) * pull;
          fa.fy += (dy / dist) * pull;
        }
        if (fb) {
          fb.fx -= (dx / dist) * pull;
          fb.fy -= (dy / dist) * pull;
        }
      }

      for (const n of connectedOthers) {
        const p = posMap.get(n.address)!;
        const f = forces.get(n.address)!;
        const r = Math.hypot(p.x, p.y) || 1;
        const radialPull = (p.targetR - r) * 0.14;
        f.fx += (p.x / r) * radialPull;
        f.fy += (p.y / r) * radialPull;
        p.x += Math.max(-18, Math.min(18, f.fx * 0.45));
        p.y += Math.max(-18, Math.min(18, f.fy * 0.45));
      }
    }
  }

  const positioned: PositionedNode[] = [];
  let maxConnectedX = 0;
  for (const node of nodes) {
    if (node.address !== creatorNode?.address && !connectedSet.has(node.address)) continue;
    const p = posMap.get(node.address) ?? { x: 0, y: 0 };
    if (p.x > maxConnectedX) maxConnectedX = p.x;
    positioned.push({
      node,
      x: p.x,
      y: p.y,
      isConnected: connectedSet.has(node.address) || node.address === creatorNode?.address,
      degree: degreeMap.get(node.address) ?? 0,
      priority: nodeScore(node),
    });
  }

  let dividerX: number | null = null;
  let unlinkedCenterX: number | null = null;
  let unlinkedTopY: number | null = null;

  if (unlinked.length > 0) {
    dividerX = Math.max(210, maxConnectedX + 125);
    const cols = unlinked.length > 6 ? 2 : 1;
    const rows = Math.ceil(unlinked.length / cols);
    const colSpacing = 148;
    const rowSpacing = 78;
    const startX = dividerX + 115;
    const startY = -((rows - 1) * rowSpacing) / 2;
    unlinkedCenterX = startX + ((cols - 1) * colSpacing) / 2;
    unlinkedTopY = startY - 62;

    unlinked.forEach((node, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      positioned.push({
        node,
        x: startX + col * colSpacing,
        y: startY + row * rowSpacing,
        isConnected: false,
        degree: 0,
        priority: nodeScore(node),
      });
    });
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of positioned) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  if (unlinkedTopY !== null && unlinkedTopY - 28 < minY) minY = unlinkedTopY - 28;
  if (!Number.isFinite(minX)) {
    minX = -200;
    maxX = 200;
    minY = -150;
    maxY = 150;
  }

  const padLeft = 105;
  const padRight = unlinked.length > 0 ? 155 : 105;
  const padY = 85;
  minX -= padLeft;
  maxX += padRight;
  minY -= padY;
  maxY += padY;
  const width = Math.max(320, maxX - minX);
  const height = Math.max(240, maxY - minY);

  return {
    positioned,
    bounds: {
      minX,
      maxX,
      minY,
      maxY,
      width,
      height,
      cx: (minX + maxX) / 2,
      cy: (minY + maxY) / 2,
    },
    dividerX,
    unlinkedCenterX,
    unlinkedTopY,
  };
}

const EDGE_FILTERS: { id: 'ALL' | Edge['kind']; label: string }[] = [
  { id: 'ALL', label: 'All Edges' },
  { id: 'deposited_to_creator_in_tx', label: 'Verified Deposits' },
  { id: 'cosigned_with_creator', label: 'Co-Signed' },
  { id: 'appears_in_multiple_deposit_txs', label: 'Recurring' },
  { id: 'same_slot_as', label: 'Same-Slot' },
];

const ROLE_FILTERS: { id: 'ALL' | WalletRole | 'dual_overlap'; label: string }[] = [
  { id: 'ALL', label: 'All Roles' },
  { id: 'creator_address', label: 'Creator' },
  { id: 'creator_linked_deposit_wallet', label: 'Deposit Senders' },
  { id: 'high_pnl_trader', label: 'Ranked Traders' },
  { id: 'dual_overlap', label: 'Deposit + Ranked' },
  { id: 'early_buyer', label: 'Early Buyers' },
];

function aggregateDisplayEdges(rawEdges: Edge[]): Edge[] {
  const grouped = new Map<string, { from: string; to: string; kind: Edge['kind']; sigs: Set<string>; evs: Set<string> }>();
  for (const edge of rawEdges) {
    const key = `${edge.from}::${edge.to}::${edge.kind}`;
    let entry = grouped.get(key);
    if (!entry) {
      entry = { from: edge.from, to: edge.to, kind: edge.kind, sigs: new Set(), evs: new Set() };
      grouped.set(key, entry);
    }
    for (const sig of edge.transactionSignatures) entry.sigs.add(sig);
    for (const ev of edge.evidenceIds) entry.evs.add(ev);
  }
  return [...grouped.values()].map(entry => ({
    from: entry.from,
    to: entry.to,
    kind: entry.kind,
    transactionSignatures: [...entry.sigs],
    evidenceIds: [...entry.evs],
  }));
}

function edgeCategoryLabel(kind: Edge['kind']): string {
  if (kind === 'deposited_to_creator_in_tx' || kind === 'appears_in_multiple_deposit_txs') {
    return 'Money Movement (Verified Transfer)';
  }
  if (kind === 'cosigned_with_creator') {
    return 'Signer Participation (Non-Transfer)';
  }
  return 'Temporal Co-Occurrence Only (Non-Ownership)';
}

export function WalletGraph({
  nodes,
  edges,
  evidenceById,
  onSelectEvidence,
  onInspectCapitalFlow,
  initialWallet,
}: {
  nodes: WalletNode[];
  edges: Edge[];
  evidenceById?: Map<string, EvidenceItem>;
  onSelectEvidence: (evidenceId: string) => void;
  onInspectCapitalFlow?: (walletAddress: string) => void;
  initialWallet?: string | null;
}) {
  const synthetic = useContext(SyntheticEvidence);
  const denseDefaultDeposits = edges.length > 24 && edges.some(e => e.kind === 'deposited_to_creator_in_tx');
  const [viewMode, setViewMode] = useState<'canvas' | 'accessible'>('canvas');
  const [isExpanded, setIsExpanded] = useState(false);
  const [focusConnected, setFocusConnected] = useState(false);
  const [aggregateParallel, setAggregateParallel] = useState(() => edges.length > 24);
  const [edgeFilter, setEdgeFilter] = useState<'ALL' | Edge['kind']>(() =>
    denseDefaultDeposits ? 'deposited_to_creator_in_tx' : 'ALL',
  );
  const [roleFilter, setRoleFilter] = useState<'ALL' | WalletRole | 'dual_overlap'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [hoveredNodeAddr, setHoveredNodeAddr] = useState<string | null>(null);
  const [hoveredEdgeIdx, setHoveredEdgeIdx] = useState<number | null>(null);
  const [selectedNodeAddr, setSelectedNodeAddr] = useState<string | null>(() => initialWallet ?? (nodes.length <= 18 ? nodes[0]?.address ?? null : null));
  const [selectedEdgeIdx, setSelectedEdgeIdx] = useState<number | null>(null);

  const displayEdges = useMemo(
    () => (aggregateParallel ? aggregateDisplayEdges(edges) : edges),
    [aggregateParallel, edges],
  );

  const visibleRoleAddresses = useMemo(() => {
    if (roleFilter === 'ALL') return null;
    const set = new Set<string>();
    for (const node of nodes) {
      if (roleFilter === 'dual_overlap') {
        if (node.roles.includes('creator_linked_deposit_wallet') && node.roles.includes('high_pnl_trader')) {
          set.add(node.address);
        }
      } else if (node.roles.includes(roleFilter)) {
        set.add(node.address);
      }
      // Keep creator visible as structural anchor when filtering deposit/ranked wallets
      if (node.roles.includes('creator_address')) set.add(node.address);
    }
    return set;
  }, [nodes, roleFilter]);

  const graphRef = useRef<HTMLElement>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 });
  const userInteractedRef = useRef(false);

  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const panAnchorRef = useRef<{ x: number; y: number; camX: number; camY: number } | null>(null);
  const pinchAnchorRef = useRef<{ dist: number; zoom: number; midX: number; midY: number; camX: number; camY: number } | null>(null);

  const layout = useMemo(() => computeLayout(nodes, edges), [nodes, edges]);
  const { positioned, bounds, dividerX, unlinkedCenterX, unlinkedTopY } = layout;
  const byAddress = useMemo(() => new Map(positioned.map(p => [p.node.address, p])), [positioned]);

  const computeFitCamera = useCallback(
    (w: number, h: number): Camera => {
      if (w <= 0 || h <= 0) return { x: 0, y: 0, zoom: 1 };
      const fitZ = Math.min(1.25, Math.max(0.2, Math.min((w - 56) / bounds.width, (h - 48) / bounds.height)));
      return {
        zoom: Number(fitZ.toFixed(3)),
        x: w / 2 - bounds.cx * fitZ,
        y: h / 2 - bounds.cy * fitZ,
      };
    },
    [bounds],
  );

  const effectiveW = canvasSize.width || 720;
  const effectiveH = canvasSize.height || 540;
  const fitZoom = useMemo(() => computeFitCamera(effectiveW, effectiveH).zoom, [computeFitCamera, effectiveW, effectiveH]);

  // Measure canvas container accurately on mount, resize, and fullscreen toggle
  useEffect(() => {
    const el = canvasWrapRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(260, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      setCanvasSize(prev => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isExpanded, viewMode]);

  // Auto-fit when graph dataset changes or fullscreen toggles, and keep fitted on resize until user pans/zooms
  useEffect(() => {
    userInteractedRef.current = false;
  }, [nodes, edges, isExpanded]);

  useEffect(() => {
    if (!userInteractedRef.current && canvasSize.width > 0 && canvasSize.height > 0) {
      setCamera(computeFitCamera(canvasSize.width, canvasSize.height));
    }
  }, [canvasSize, computeFitCamera]);

  useDialogInteraction(isExpanded, graphRef, () => setIsExpanded(false));

  const edgeVisuals = useMemo<EdgeVisual[]>(() => {
    const pairCounts = new Map<string, number>();
    const pairOffsets = new Map<string, number>();
    const pairKey = (e: Edge) => [e.from, e.to].sort().join('::');

    const visibleEdges = displayEdges
      .map((edge, index) => ({ edge, index }))
      .filter(
        ({ edge }) =>
          (edgeFilter === 'ALL' || edge.kind === edgeFilter) &&
          (!visibleRoleAddresses || (visibleRoleAddresses.has(edge.from) && visibleRoleAddresses.has(edge.to))),
      );

    for (const { edge } of visibleEdges) {
      const key = pairKey(edge);
      pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
    }

    return visibleEdges.flatMap(({ edge, index }) => {
      const from = byAddress.get(edge.from);
      const to = byAddress.get(edge.to);
      if (!from || !to) return [];

      const key = pairKey(edge);
      const count = pairCounts.get(key) ?? 1;
      const seen = pairOffsets.get(key) ?? 0;
      pairOffsets.set(key, seen + 1);

      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;

      const spreadStep = count > 3 ? 20 : 32;
      const spread = (seen - (count - 1) / 2) * spreadStep;
      const cx = (from.x + to.x) / 2 + nx * spread;
      const cy = (from.y + to.y) / 2 + ny * spread;

      const startTrim = from.node.roles.includes('creator_address') ? 26 : 16;
      const endTrim = to.node.roles.includes('creator_address') ? 28 : 18;
      const startX = from.x + (dx / len) * startTrim;
      const startY = from.y + (dy / len) * startTrim;
      const endX = to.x - (dx / len) * endTrim;
      const endY = to.y - (dy / len) * endTrim;

      const path = `M ${startX.toFixed(1)} ${startY.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${endX.toFixed(1)} ${endY.toFixed(1)}`;
      const midX = 0.25 * startX + 0.5 * cx + 0.25 * endX;
      const midY = 0.25 * startY + 0.5 * cy + 0.25 * endY;

      return [{ index, edge, from, to, path, labelX: midX, labelY: midY }];
    });
  }, [displayEdges, edgeFilter, byAddress, visibleRoleAddresses]);

  const selectedNode = selectedNodeAddr ? (byAddress.get(selectedNodeAddr)?.node ?? null) : null;
  const selectedEdge = selectedEdgeIdx !== null ? (displayEdges[selectedEdgeIdx] ?? null) : null;
  const selectedVisual = edgeVisuals.find(visual => visual.index === selectedEdgeIdx);
  const activeFocusAddr = selectedEdge ? null : hoveredNodeAddr ?? selectedNodeAddr;

  const connectedAddressesForSelection = useMemo(() => {
    const set = new Set<string>();
    if (activeFocusAddr) {
      set.add(activeFocusAddr);
      for (const e of displayEdges) {
        if (edgeFilter !== 'ALL' && e.kind !== edgeFilter) continue;
        if (e.from === activeFocusAddr) set.add(e.to);
        if (e.to === activeFocusAddr) set.add(e.from);
      }
    } else if (selectedEdge) {
      set.add(selectedEdge.from);
      set.add(selectedEdge.to);
    }
    return set;
  }, [displayEdges, edgeFilter, selectedEdge, activeFocusAddr]);

  const connectedEdgesForNode = selectedNode
    ? displayEdges
        .map((edge, index) => ({ edge, index }))
        .filter(({ edge }) => (edgeFilter === 'ALL' || edge.kind === edgeFilter) &&
          (edge.from === selectedNode.address || edge.to === selectedNode.address))
    : [];

  // Search matches
  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return positioned
      .filter(p => {
        if (p.node.address.toLowerCase().includes(q)) return true;
        return p.node.roles.some(r => walletRoleLabel(r).toLowerCase().includes(q));
      })
      .slice(0, 8);
  }, [positioned, searchQuery]);

  const zoomAroundPoint = useCallback((nextZoomRaw: number, anchorX: number, anchorY: number) => {
    userInteractedRef.current = true;
    setCamera(prev => {
      const nextZoom = Math.min(3.2, Math.max(0.2, Number(nextZoomRaw.toFixed(3))));
      const ratio = nextZoom / prev.zoom;
      return {
        zoom: nextZoom,
        x: anchorX - (anchorX - prev.x) * ratio,
        y: anchorY - (anchorY - prev.y) * ratio,
      };
    });
  }, []);

  const zoomOnWheel = useCallback((event: WheelEvent) => {
    if (!isExpanded && !event.ctrlKey) return;
    event.preventDefault();
    const rect = (event.currentTarget as SVGSVGElement).getBoundingClientRect();
    const factor = event.deltaY < 0 ? 1.14 : 1 / 1.14;
    zoomAroundPoint(camera.zoom * factor, event.clientX - rect.left, event.clientY - rect.top);
  }, [camera.zoom, isExpanded, zoomAroundPoint]);

  useEffect(() => {
    const viewport = canvasWrapRef.current?.querySelector('svg.graph-viewport');
    viewport?.addEventListener('wheel', zoomOnWheel as EventListener, { passive: false });
    return () => viewport?.removeEventListener('wheel', zoomOnWheel as EventListener);
  }, [viewMode, zoomOnWheel]);

  const focusOnWallet = useCallback(
    (address: string) => {
      const target = byAddress.get(address);
      if (!target) return;
      userInteractedRef.current = true;
      setSelectedNodeAddr(address);
      setSelectedEdgeIdx(null);
      setSearchFocused(false);
      const targetZoom = Math.max(fitZoom * 1.6, nodes.length > 20 ? 0.92 : 1.05);
      setCamera({
        zoom: targetZoom,
        x: effectiveW / 2 - target.x * targetZoom,
        y: effectiveH / 2 - target.y * targetZoom,
      });
    },
    [byAddress, effectiveH, effectiveW, fitZoom, nodes.length],
  );

  // Zoom-based Level of Detail + Greedy Screen-Space Label Collision Avoidance
  const relativeZoom = camera.zoom / Math.max(0.15, fitZoom);
  const lodTier: 'macro' | 'mid' | 'detail' =
    nodes.length <= 14 || relativeZoom >= 1.45 ? 'detail' : relativeZoom >= 1.02 ? 'mid' : 'macro';

  const visibleLabelOffsets = useMemo(() => {
    const result = new Map<string, { dx: number; dy: number }>();
    const placed: { x1: number; y1: number; x2: number; y2: number }[] = [];

    const candidates = positioned
      .map(p => {
        const isSelected = selectedNodeAddr === p.node.address;
        const isHovered = hoveredNodeAddr === p.node.address;
        const isCreator = p.node.roles.includes('creator_address');
        const isNeighbor = activeFocusAddr !== null && connectedAddressesForSelection.has(p.node.address);
        let score = p.priority;
        if (isSelected) score += 2000;
        if (isHovered) score += 1800;
        if (isNeighbor && connectedAddressesForSelection.size <= 14) score += 600;
        if (isCreator) score += 1000;
        const mustConsider =
          isSelected ||
          isHovered ||
          isCreator ||
          (isNeighbor && connectedAddressesForSelection.size <= 14);
        return { p, score, mustConsider };
      })
      .sort((a, b) => b.score - a.score);

    const maxLabels = lodTier === 'detail' ? candidates.length : lodTier === 'mid' ? 20 : 12;
    const pillW = 88;
    const pillH = 19;
    const pad = nodes.length > 18 && lodTier === 'macro' ? 14 : 7;

    // Precompute screen-space node disc boxes so labels never cover neighboring nodes
    const nodeBoxes = positioned.map(np => {
      const nsx = np.x * camera.zoom + camera.x;
      const nsy = np.y * camera.zoom + camera.y;
      const nr = (np.node.roles.includes('creator_address') ? 25 : 13) * Math.min(1.15, Math.max(0.65, camera.zoom)) + 4;
      return { addr: np.node.address, x1: nsx - nr, y1: nsy - nr, x2: nsx + nr, y2: nsy + nr };
    });

    for (const { p, mustConsider } of candidates) {
      if (!mustConsider && result.size >= maxLabels) continue;
      if (lodTier === 'macro' && nodes.length > 18 && !mustConsider && p.degree < 4) continue;

      const sx = p.x * camera.zoom + camera.x;
      const sy = p.y * camera.zoom + camera.y;
      if (sx < -60 || sx > effectiveW + 60 || sy < -40 || sy > effectiveH + 40) continue;

      const rScreen = (p.node.roles.includes('creator_address') ? 24 : 13) * Math.min(1.15, Math.max(0.7, camera.zoom));
      const slots = [
        { dx: 0, dy: rScreen + 15 },
        { dx: 0, dy: -(rScreen + 15) },
        { dx: rScreen + 52, dy: 0 },
        { dx: -(rScreen + 52), dy: 0 },
      ];

      for (const slot of slots) {
        const x1 = sx + slot.dx - pillW / 2 - pad;
        const x2 = sx + slot.dx + pillW / 2 + pad;
        const y1 = sy + slot.dy - pillH / 2 - pad;
        const y2 = sy + slot.dy + pillH / 2 + pad;
        const overlapsLabel = placed.some(b => !(x2 < b.x1 || x1 > b.x2 || y2 < b.y1 || y1 > b.y2));
        if (overlapsLabel) continue;
        const overlapsNode = nodeBoxes.some(
          nb => nb.addr !== p.node.address && !(x2 - pad < nb.x1 || x1 + pad > nb.x2 || y2 - pad < nb.y1 || y1 + pad > nb.y2),
        );
        if (!overlapsNode) {
          placed.push({ x1, y1, x2, y2 });
          result.set(p.node.address, slot);
          break;
        }
      }
    }
    return result;
  }, [
    activeFocusAddr,
    camera.x,
    camera.y,
    camera.zoom,
    effectiveH,
    effectiveW,
    connectedAddressesForSelection,
    hoveredNodeAddr,
    lodTier,
    nodes.length,
    positioned,
    selectedNodeAddr,
  ]);

  const handleFitView = () => {
    userInteractedRef.current = false;
    setCamera(computeFitCamera(effectiveW, effectiveH));
  };
  const handleResetView = handleFitView;

  const renderCitationChip = (id: string) => (
    <button
      key={id}
      type="button"
      className="evidence-chip"
      title={`Evidence ID: ${id}`}
      onClick={() => onSelectEvidence(id)}
    >
      {evidenceCitationLabel(evidenceById?.get(id), id)}
    </button>
  );

  if (nodes.length === 0) {
    return (
      <section className="panel" aria-labelledby="graph-empty-heading">
        <div className="panel-header">
          <h2 id="graph-empty-heading" className="panel-title">
            Wallet Relationship Graph
          </h2>
          <span className="badge badge-neutral">0 Wallets</span>
        </div>
        <div className="panel-body">
          <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
            No verified or candidate wallets were resolved in the investigation scope. Unavailable providers or unindexed
            mints produce an empty graph rather than inferred links.
          </p>
        </div>
      </section>
    );
  }

  // Minimap viewport indicator in world coordinates
  const worldLeft = -camera.x / camera.zoom;
  const worldTop = -camera.y / camera.zoom;
  const worldW = effectiveW / camera.zoom;
  const worldH = effectiveH / camera.zoom;
  const showAllMarkers = edgeVisuals.length <= 40 || lodTier !== 'macro';
  const zoomPercent = Math.round((camera.zoom / Math.max(0.01, fitZoom)) * 100);

  return (
    <section
      ref={graphRef}
      className={isExpanded ? 'panel graph-panel-expanded' : 'panel'}
      aria-labelledby="graph-section-heading"
      role={isExpanded ? 'dialog' : undefined}
      aria-modal={isExpanded || undefined}
      tabIndex={isExpanded ? -1 : undefined}
    >
      <div className="panel-header">
        <div>
          <h2 id="graph-section-heading" className="panel-title" tabIndex={-1}>
            Wallet Relationship &amp; Flow Graph
          </h2>
          <div className="panel-subtitle">
            {nodes.length} observed wallets · {displayEdges.length} displayed{' '}
            {aggregateParallel && displayEdges.length !== edges.length ? `(${edges.length} raw) ` : ''}
            evidence-backed {displayEdges.length === 1 ? 'edge' : 'edges'}
            {synthetic && <span className="badge badge-synthetic">Synthetic Data</span>}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
          {viewMode === 'canvas' && (
            <>
              {edges.length > 0 && (
                <button
                  type="button"
                  className={`btn btn-sm ${aggregateParallel ? 'btn-primary' : ''}`}
                  aria-pressed={aggregateParallel}
                  onClick={() => {
                    setAggregateParallel(v => !v);
                    setSelectedEdgeIdx(null);
                  }}
                >
                  {aggregateParallel ? 'Aggregated Edges' : 'All Raw Edges'}
                </button>
              )}
              <button
                type="button"
                className={`btn btn-sm ${focusConnected ? 'btn-primary' : ''}`}
                aria-pressed={focusConnected}
                onClick={() => setFocusConnected(v => !v)}
              >
                <Crosshair size={13} strokeWidth={1.85} aria-hidden="true" />
                Focus Selection
              </button>
              <button
                type="button"
                className="btn btn-sm"
                aria-pressed={isExpanded}
                data-initial-dialog-focus
                onClick={() => setIsExpanded(v => !v)}
                aria-label={isExpanded ? 'Exit fullscreen graph' : 'Expand graph fullscreen'}
              >
                {isExpanded ? <Minimize2 size={13} strokeWidth={1.85} aria-hidden="true" /> : <Expand size={13} strokeWidth={1.85} aria-hidden="true" />}
                <span>{isExpanded ? 'Exit Fullscreen' : 'Fullscreen'}</span>
              </button>
            </>
          )}
          <button
            type="button"
            className={`btn btn-sm ${viewMode === 'canvas' ? 'btn-primary' : ''}`}
            aria-pressed={viewMode === 'canvas'}
            onClick={() => {
              setViewMode('canvas');
            }}
          >
            <Share2 size={13} strokeWidth={1.85} aria-hidden="true" />
            Graph
          </button>
          <button
            type="button"
            className={`btn btn-sm ${viewMode === 'accessible' ? 'btn-primary' : ''}`}
            aria-pressed={viewMode === 'accessible'}
            onClick={() => {
              setIsExpanded(false);
              setViewMode('accessible');
            }}
          >
            <Table size={13} strokeWidth={1.85} aria-hidden="true" />
            Matrix
          </button>
        </div>
      </div>

      <div className="panel-body graph-panel-body">
        {viewMode === 'accessible' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <div>
              <h3 className="panel-title" style={{ marginBottom: '0.55rem' }}>
                Observed Wallet Nodes ({nodes.length})
              </h3>
              <div className="table-wrap" style={{ maxHeight: '420px', overflowY: 'auto' }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Wallet Address</th>
                      <th>Observed Roles</th>
                      <th>Evidence Citations</th>
                    </tr>
                  </thead>
                  <tbody>
                    {nodes.map(node => (
                      <tr key={node.address}>
                        <td>
                          <CopyableIdentifier value={node.address} kind="address" />
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                            {node.roles.map(role => (
                              <span key={role} className="badge badge-neutral">
                                {walletRoleLabel(role)}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                            {node.evidenceIds.map(renderCitationChip)}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h3 className="panel-title" style={{ marginBottom: '0.55rem' }}>
                Verified Relationship Edges ({edges.length})
              </h3>
              {edges.length === 0 ? (
                <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                  No verified transfer or signer edges exist between observed wallets.
                </p>
              ) : (
                <div className="table-wrap" style={{ maxHeight: '420px', overflowY: 'auto' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Relationship</th>
                        <th>From</th>
                        <th>To</th>
                        <th>Supporting Transactions</th>
                        <th>Evidence</th>
                      </tr>
                    </thead>
                    <tbody>
                      {edges.map((edge, idx) => (
                        <tr key={idx}>
                          <td style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{edgeLabel(edge.kind)}</td>
                          <td>
                            <CopyableIdentifier value={edge.from} kind="address" />
                          </td>
                          <td>
                            <CopyableIdentifier value={edge.to} kind="address" />
                          </td>
                          <td>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                              {edge.transactionSignatures.map(sig => (
                                <CopyableIdentifier key={sig} value={sig} kind="tx" />
                              ))}
                            </div>
                          </td>
                          <td>
                            <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                              {edge.evidenceIds.map(renderCitationChip)}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className={isExpanded ? 'graph-layout graph-layout-expanded' : 'graph-layout'}>
            <div className="graph-stage">
              <div className="graph-toolbar">
                <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => zoomAroundPoint(camera.zoom * 1.25, effectiveW / 2, effectiveH / 2)}
                    aria-label="Zoom in graph"
                  >
                    <ZoomIn size={13} strokeWidth={1.85} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => zoomAroundPoint(camera.zoom / 1.25, effectiveW / 2, effectiveH / 2)}
                    aria-label="Zoom out graph"
                  >
                    <ZoomOut size={13} strokeWidth={1.85} aria-hidden="true" />
                  </button>
                  <button type="button" className="btn btn-sm" onClick={handleFitView} aria-label="Fit graph to canvas">
                    <Maximize2 size={12} strokeWidth={1.85} aria-hidden="true" />
                    <span>Fit</span>
                  </button>
                  <button type="button" className="btn btn-sm" onClick={handleResetView} aria-label="Reset graph view">
                    <RotateCcw size={12} strokeWidth={1.85} aria-hidden="true" />
                    <span className="mono tabular">{zoomPercent}%</span>
                  </button>
                </div>

                {/* Wallet Search & Focus */}
                <div className="graph-search-wrap">
                  <Search size={13} strokeWidth={1.8} className="graph-search-icon" aria-hidden="true" />
                  <input
                    type="search"
                    className="graph-search-input"
                    placeholder="Find wallet or role…"
                    aria-label="Search and focus wallet in graph"
                    value={searchQuery}
                    onFocus={() => setSearchFocused(true)}
                    onBlur={() => window.setTimeout(() => setSearchFocused(false), 160)}
                    onChange={e => {
                      setSearchQuery(e.target.value);
                      setSearchFocused(true);
                    }}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && searchMatches[0]) {
                        e.preventDefault();
                        focusOnWallet(searchMatches[0].node.address);
                      }
                    }}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      className="graph-search-clear"
                      aria-label="Clear wallet search"
                      onClick={() => setSearchQuery('')}
                    >
                      <X size={12} aria-hidden="true" />
                    </button>
                  )}
                  {searchFocused && searchMatches.length > 0 && (
                    <div className="graph-search-dropdown" role="listbox" aria-label="Matching wallets">
                      {searchMatches.map(m => (
                        <button
                          key={m.node.address}
                          type="button"
                          role="option"
                          aria-selected={selectedNodeAddr === m.node.address}
                          className="graph-search-option"
                          onMouseDown={e => {
                            e.preventDefault();
                            focusOnWallet(m.node.address);
                          }}
                        >
                          <span className="mono">{truncateAddress(m.node.address, 6, 5)}</span>
                          <span className="badge badge-neutral" style={{ fontSize: '0.65rem' }}>
                            {primaryRoleTag(m.node.roles)} · {m.degree} edges
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="graph-pan-pad" style={{ display: 'flex', gap: '0.2rem', alignItems: 'center' }} aria-label="Pan graph controls">
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    style={{ padding: '0.3rem 0.45rem' }}
                    aria-label="Pan left"
                    onClick={() => { userInteractedRef.current = true; setCamera(c => ({ ...c, x: c.x + 64 })); }}
                  >
                    <ArrowLeft size={13} strokeWidth={1.85} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    style={{ padding: '0.3rem 0.45rem' }}
                    aria-label="Pan up"
                    onClick={() => { userInteractedRef.current = true; setCamera(c => ({ ...c, y: c.y + 64 })); }}
                  >
                    <ArrowUp size={13} strokeWidth={1.85} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    style={{ padding: '0.3rem 0.45rem' }}
                    aria-label="Pan down"
                    onClick={() => { userInteractedRef.current = true; setCamera(c => ({ ...c, y: c.y - 64 })); }}
                  >
                    <ArrowDown size={13} strokeWidth={1.85} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    style={{ padding: '0.3rem 0.45rem' }}
                    aria-label="Pan right"
                    onClick={() => { userInteractedRef.current = true; setCamera(c => ({ ...c, x: c.x - 64 })); }}
                  >
                    <ArrowRight size={13} strokeWidth={1.85} aria-hidden="true" />
                  </button>
                </div>
              </div>

              {displayEdges.length > 0 && (
                <div className="graph-filter-bar" role="group" aria-label="Filter graph edge types and wallet roles">
                  {EDGE_FILTERS.map(f => {
                    const count = f.id === 'ALL' ? displayEdges.length : displayEdges.filter(e => e.kind === f.id).length;
                    if (f.id !== 'ALL' && count === 0) return null;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        className={`btn btn-sm ${edgeFilter === f.id ? 'btn-primary' : 'btn-ghost'}`}
                        style={{ minHeight: '28px', padding: '0.18rem 0.56rem', fontSize: '0.72rem' }}
                        aria-pressed={edgeFilter === f.id}
                        onClick={() => {
                          setEdgeFilter(f.id);
                          setHoveredEdgeIdx(null);
                          if (f.id !== 'ALL' && selectedEdge?.kind !== f.id) setSelectedEdgeIdx(null);
                        }}
                      >
                        <span>{f.label}</span>
                        <span className="mono tabular" style={{ opacity: 0.78, fontSize: '0.68rem' }}>
                          {count}
                        </span>
                      </button>
                    );
                  })}
                  <span style={{ width: '1px', height: '18px', background: 'var(--hairline-strong)', alignSelf: 'center', margin: '0 0.2rem' }} aria-hidden="true" />
                  {ROLE_FILTERS.map(rf => (
                    <button
                      key={rf.id}
                      type="button"
                      className={`btn btn-sm ${roleFilter === rf.id ? 'btn-primary' : 'btn-ghost'}`}
                      style={{ minHeight: '28px', padding: '0.18rem 0.52rem', fontSize: '0.71rem' }}
                      aria-pressed={roleFilter === rf.id}
                      onClick={() => setRoleFilter(rf.id)}
                    >
                      {rf.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Dense-graph focused-view notice with one-click reveal of all relationship types */}
              {displayEdges.length > edgeVisuals.length && (
                <div className="graph-focus-notice" role="status">
                  <span>
                    Showing <strong className="mono">{edgeVisuals.length}</strong> of{' '}
                    <strong className="mono">{displayEdges.length}</strong> displayed edges
                    {edgeFilter === 'deposited_to_creator_in_tx'
                      ? ' (Verified Deposits focus for dense-graph readability)'
                      : ' (filtered view)'}
                    .
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ minHeight: '26px', padding: '0.12rem 0.55rem', fontSize: '0.72rem' }}
                    onClick={() => {
                      setEdgeFilter('ALL');
                      setRoleFilter('ALL');
                    }}
                  >
                    Reveal All Relationships ({displayEdges.length})
                  </button>
                </div>
              )}

              <div
                ref={canvasWrapRef}
                className={isExpanded ? 'graph-canvas-wrap graph-canvas-wrap-expanded' : 'graph-canvas-wrap'}
              >
                <svg
                  className="graph-viewport"
                  viewBox={`0 0 ${effectiveW} ${effectiveH}`}
                  width="100%"
                  height="100%"
                  role="region"
                  aria-label="Interactive Solana wallet relationship graph. Drag or pinch to pan and zoom, or tab through wallets and relationships."
                  style={{ display: 'block', width: '100%', height: '100%', cursor: 'grab' }}
                  onPointerDown={e => {
                    if (e.button !== 0 || pointersRef.current.size === 2) return;
                    const target = e.target as Element;
                    target.setPointerCapture(e.pointerId);
                    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
                    if (pointersRef.current.size === 2) {
                      userInteractedRef.current = true;
                      const pts = [...pointersRef.current.values()];
                      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
                      const rect = e.currentTarget.getBoundingClientRect();
                      pinchAnchorRef.current = {
                        dist,
                        zoom: camera.zoom,
                        midX: (pts[0].x + pts[1].x) / 2 - rect.left,
                        midY: (pts[0].y + pts[1].y) / 2 - rect.top,
                        camX: camera.x,
                        camY: camera.y,
                      };
                      panAnchorRef.current = null;
                      return;
                    }
                    if (target.closest('[data-interactive]')) return;
                    userInteractedRef.current = true;
                    panAnchorRef.current = { x: e.clientX, y: e.clientY, camX: camera.x, camY: camera.y };
                  }}
                  onPointerMove={e => {
                    if (!pointersRef.current.has(e.pointerId)) return;
                    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
                    if (pointersRef.current.size === 2 && pinchAnchorRef.current) {
                      const pts = [...pointersRef.current.values()];
                      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
                      const anchor = pinchAnchorRef.current;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
                      const midY = (pts[0].y + pts[1].y) / 2 - rect.top;
                      const nextZoom = Math.min(3.2, Math.max(0.2, anchor.zoom * (dist / anchor.dist)));
                      const ratio = nextZoom / anchor.zoom;
                      setCamera({
                        zoom: nextZoom,
                        x: midX - (anchor.midX - anchor.camX) * ratio,
                        y: midY - (anchor.midY - anchor.camY) * ratio,
                      });
                      return;
                    }
                    const anchor = panAnchorRef.current;
                    if (!anchor) return;
                    setCamera(c => ({
                      ...c,
                      x: anchor.camX + (e.clientX - anchor.x),
                      y: anchor.camY + (e.clientY - anchor.y),
                    }));
                  }}
                  onPointerUp={e => {
                    pointersRef.current.delete(e.pointerId);
                    if (pointersRef.current.size < 2) pinchAnchorRef.current = null;
                    if (pointersRef.current.size === 0) panAnchorRef.current = null;
                  }}
                  onLostPointerCapture={e => {
                    if (!pointersRef.current.delete(e.pointerId)) return;
                    pinchAnchorRef.current = null;
                    panAnchorRef.current = null;
                  }}
                >
                  <defs>
                    <pattern id="violetGrid" width="32" height="32" patternUnits="userSpaceOnUse">
                      <path
                        d="M 32 0 L 0 0 0 32"
                        fill="none"
                        stroke="rgba(167, 139, 250, 0.05)"
                        strokeWidth="1"
                      />
                    </pattern>
                    <filter id="violet-glow" x="-35%" y="-35%" width="170%" height="170%">
                      <feGaussianBlur stdDeviation="2.8" result="blur" />
                      <feMerge>
                        <feMergeNode in="blur" />
                        <feMergeNode in="SourceGraphic" />
                      </feMerge>
                    </filter>
                    <marker id="arrow-deposit" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                      <path d="M 0 1 L 10 5 L 0 9 z" fill="#22d3ee" />
                    </marker>
                    <marker id="arrow-cosign" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                      <path d="M 0 1 L 10 5 L 0 9 z" fill="#a78bfa" />
                    </marker>
                    <marker id="arrow-recur" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                      <path d="M 0 1 L 10 5 L 0 9 z" fill="#34d399" />
                    </marker>
                  </defs>

                  <rect width={effectiveW} height={effectiveH} fill="url(#violetGrid)" />

                  <g transform={`translate(${camera.x}, ${camera.y}) scale(${camera.zoom})`}>
                    {dividerX !== null && unlinkedCenterX !== null && unlinkedTopY !== null && (
                      <g>
                        <line
                          x1={dividerX}
                          y1={bounds.minY + 35}
                          x2={dividerX}
                          y2={bounds.maxY - 35}
                          stroke="rgba(167, 139, 250, 0.2)"
                          strokeWidth={1.2 / Math.max(0.5, camera.zoom)}
                          strokeDasharray="4 6"
                        />
                        <g transform={`translate(${unlinkedCenterX}, ${unlinkedTopY}) scale(${1 / Math.max(0.55, Math.min(1.15, camera.zoom))})`}>
                          <text textAnchor="middle" fill="#c4b5fd" fontSize="11" fontWeight="600">
                            Unlinked Observed Wallets
                          </text>
                          <text y="14" textAnchor="middle" fill="#8f8aae" fontSize="9.5">
                            No verified deposit or signer edge
                          </text>
                        </g>
                      </g>
                    )}

                    {edgeVisuals.map(ev => {
                      const isSelected = selectedEdgeIdx === ev.index;
                      const isHovered = hoveredEdgeIdx === ev.index;
                      const isNodeConnected =
                        activeFocusAddr !== null &&
                        (ev.edge.from === activeFocusAddr || ev.edge.to === activeFocusAddr);
                      const hasSelection = activeFocusAddr !== null || selectedEdgeIdx !== null;
                      const dimmedByFocus =
                        focusConnected &&
                        ((activeFocusAddr !== null && !isNodeConnected) ||
                          (selectedEdgeIdx !== null && !isSelected));

                      const color = edgeColor(ev.edge.kind);
                      const showMarker = (showAllMarkers || isSelected || isHovered || isNodeConnected) && ev.edge.kind !== 'same_slot_as';
                      const marker = !showMarker
                        ? undefined
                        : ev.edge.kind === 'deposited_to_creator_in_tx'
                          ? 'url(#arrow-deposit)'
                          : ev.edge.kind === 'cosigned_with_creator'
                            ? 'url(#arrow-cosign)'
                            : ev.edge.kind === 'appears_in_multiple_deposit_txs'
                              ? 'url(#arrow-recur)'
                              : undefined;

                      const restingOpacity = edgeVisuals.length > 40 ? 0.24 : 0.72;
                      const baseOpacity = dimmedByFocus
                        ? 0.06
                          : isSelected || (!selectedEdge && (isHovered || isNodeConnected))
                          ? 0.96
                          : hasSelection
                            ? 0.16
                            : restingOpacity;

                      const strokeW =
                        isSelected || isHovered
                          ? 2.8 / Math.max(0.65, camera.zoom)
                          : isNodeConnected
                            ? 2.1 / Math.max(0.65, camera.zoom)
                            : (edgeVisuals.length > 40 ? 1.15 : 1.7) / Math.max(0.65, camera.zoom);

                      return (
                        <g
                          key={ev.index}
                          data-interactive="true"
                          role="button"
                          tabIndex={0}
                          aria-pressed={isSelected}
                          aria-label={`${edgeLabel(ev.edge.kind)} between ${truncateAddress(ev.edge.from)} and ${truncateAddress(ev.edge.to)}`}
                          style={{ cursor: 'pointer', transition: 'opacity 160ms ease' }}
                          opacity={baseOpacity}
                          onMouseEnter={() => setHoveredEdgeIdx(ev.index)}
                          onMouseLeave={() => setHoveredEdgeIdx(prev => (prev === ev.index ? null : prev))}
                          onClick={() => {
                            setSelectedEdgeIdx(ev.index);
                            setSelectedNodeAddr(null);
                          }}
                          onKeyDown={e => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedEdgeIdx(ev.index);
                              setSelectedNodeAddr(null);
                            }
                          }}
                        >
                          <path d={ev.path} fill="none" stroke="transparent" strokeWidth={14 / Math.max(0.5, camera.zoom)} />
                          <path
                            d={ev.path}
                            fill="none"
                            stroke={color}
                            strokeWidth={strokeW}
                            strokeDasharray={edgeDash(ev.edge.kind)}
                            markerEnd={marker}
                            filter={isSelected || isHovered ? 'url(#violet-glow)' : undefined}
                          />
                          {!selectedEdge && isHovered && (
                            <g pointerEvents="none" transform={`translate(${ev.labelX}, ${ev.labelY}) scale(${1 / Math.max(0.6, Math.min(1.3, camera.zoom))})`}>
                              <rect
                                x="-54"
                                y="-10"
                                width="108"
                                height="20"
                                rx="4"
                                fill="#171025"
                                stroke={color}
                                strokeWidth="1"
                              />
                              <text
                                y="3.5"
                                textAnchor="middle"
                                fill="#ede9fe"
                                fontSize="8.8"
                                fontWeight="600"
                              >
                                {ev.edge.kind === 'deposited_to_creator_in_tx'
                                  ? `Deposit (${ev.edge.transactionSignatures.length} tx)`
                                  : ev.edge.kind === 'cosigned_with_creator'
                                    ? 'Co-Signed'
                                    : ev.edge.kind === 'appears_in_multiple_deposit_txs'
                                      ? `Recurring (${ev.edge.transactionSignatures.length} tx)`
                                      : 'Same Slot'}
                              </text>
                            </g>
                          )}
                        </g>
                      );
                    })}

                    {selectedVisual && (
                      <g pointerEvents="none" aria-hidden="true" data-selected-path>
                        <path d={selectedVisual.path} fill="none" stroke="#171025" strokeWidth={7} vectorEffect="non-scaling-stroke" />
                        <path
                          d={selectedVisual.path}
                          fill="none"
                          stroke={edgeColor(selectedVisual.edge.kind)}
                          strokeWidth={3.5}
                          strokeDasharray={edgeDash(selectedVisual.edge.kind)}
                          vectorEffect="non-scaling-stroke"
                        />
                        {selectedVisual.edge.kind !== 'same_slot_as' && (
                          <path d={selectedVisual.path} fill="none" stroke="#ede9fe" strokeWidth={1.4} className="edge-pulse-line" vectorEffect="non-scaling-stroke" />
                        )}
                      </g>
                    )}

                    {positioned.map(p => {
                      const isSelected = selectedNodeAddr === p.node.address;
                      const isHovered = hoveredNodeAddr === p.node.address;
                      const isSearchMatch =
                        searchQuery.trim().length > 0 &&
                        p.node.address.toLowerCase().includes(searchQuery.trim().toLowerCase());
                      const isFocusMember =
                        (!focusConnected ||
                          connectedAddressesForSelection.size === 0 ||
                          connectedAddressesForSelection.has(p.node.address)) &&
                        (!visibleRoleAddresses || visibleRoleAddresses.has(p.node.address));
                      const isNeighbor = activeFocusAddr !== null && connectedAddressesForSelection.has(p.node.address);
                      const strokeColor = primaryRoleColor(p.node.roles);
                      const isCreator = p.node.roles.includes('creator_address');
                      const isDualMatch =
                        p.node.roles.includes('creator_linked_deposit_wallet') &&
                        p.node.roles.includes('high_pnl_trader');

                      const baseR = isCreator
                        ? 25
                        : nodes.length > 20
                          ? isDualMatch
                            ? 14
                            : 10.5
                          : 19;

                      const labelOffset = visibleLabelOffsets.get(p.node.address);
                      const showInnerTag = lodTier === 'detail' || isCreator || isSelected || isHovered;
                      const invLabelScale = 1 / Math.max(0.55, Math.min(1.35, camera.zoom));

                      return (
                        <g
                          key={p.node.address}
                          data-interactive="true"
                          role="button"
                          tabIndex={0}
                          aria-label={`Wallet ${p.node.address}, roles: ${p.node.roles.map(walletRoleLabel).join(', ')}`}
                          transform={`translate(${p.x}, ${p.y})`}
                          opacity={isFocusMember ? 1 : 0.16}
                          style={{ cursor: 'pointer', transition: 'opacity 160ms ease' }}
                          onMouseEnter={() => setHoveredNodeAddr(p.node.address)}
                          onMouseLeave={() => setHoveredNodeAddr(prev => (prev === p.node.address ? null : prev))}
                          onClick={() => {
                            setSelectedNodeAddr(p.node.address);
                            setSelectedEdgeIdx(null);
                          }}
                          onKeyDown={e => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedNodeAddr(p.node.address);
                              setSelectedEdgeIdx(null);
                            }
                          }}
                        >
                          {/* Invisible generous touch hit target */}
                          <circle r={Math.max(22, baseR + 6)} fill="transparent" />

                          {(isSelected || isHovered || isSearchMatch) && (
                            <circle
                              r={baseR + 6}
                              fill="none"
                              stroke={isSearchMatch && !isSelected ? '#fcd34d' : strokeColor}
                              strokeWidth={1.8 / Math.max(0.6, camera.zoom)}
                              opacity={0.85}
                              filter="url(#violet-glow)"
                            />
                          )}
                          <circle
                            r={baseR}
                            fill={isSelected || isNeighbor ? '#22153a' : '#171025'}
                            stroke={strokeColor}
                            strokeWidth={(isCreator ? 2.6 : isDualMatch ? 2.1 : 1.7) / Math.max(0.7, camera.zoom)}
                          />
                          {isCreator && (
                            <circle
                              r={baseR - 5}
                              fill="none"
                              stroke="rgba(196, 181, 253, 0.4)"
                              strokeWidth="1"
                              strokeDasharray="3 3"
                            />
                          )}
                          {showInnerTag && (
                            <>
                              <text
                                y={isCreator ? '-1' : '3'}
                                textAnchor="middle"
                                fill="#ede9fe"
                                fontSize={isCreator ? '8.5' : '6.8'}
                                fontFamily="var(--font-mono)"
                                fontWeight="600"
                              >
                                {isCreator ? 'CREATOR' : primaryRoleTag(p.node.roles)}
                              </text>
                              {isCreator && (
                                <text
                                  y="9.5"
                                  textAnchor="middle"
                                  fill={strokeColor}
                                  fontSize="8.5"
                                  fontFamily="var(--font-mono)"
                                  fontWeight="600"
                                >
                                  {p.node.address.slice(-4)}
                                </text>
                              )}
                            </>
                          )}
                          {labelOffset && (
                            <g
                              transform={`translate(${labelOffset.dx / camera.zoom}, ${labelOffset.dy / camera.zoom}) scale(${invLabelScale})`}
                            >
                              <rect
                                x="-43"
                                y="-9"
                                width="86"
                                height="18"
                                rx="4"
                                fill="rgba(9, 6, 17, 0.92)"
                                stroke={isSelected ? strokeColor : 'rgba(167, 139, 250, 0.28)'}
                                strokeWidth={isSelected ? '1.2' : '0.8'}
                              />
                              <text
                                y="3.5"
                                textAnchor="middle"
                                fill="#ede9fe"
                                fontSize="9"
                                fontFamily="var(--font-mono)"
                              >
                                {truncateAddress(p.node.address, 4, 4)}
                              </text>
                            </g>
                          )}
                        </g>
                      );
                    })}
                  </g>
                </svg>

                {/* Synced Minimap Inset */}
                <div className="graph-minimap" aria-hidden="true">
                  <svg
                    viewBox={`${bounds.minX} ${bounds.minY} ${bounds.width} ${bounds.height}`}
                    width="100%"
                    height="100%"
                    preserveAspectRatio="xMidYMid meet"
                  >
                    {positioned.map(p => (
                      <circle
                        key={p.node.address}
                        cx={p.x}
                        cy={p.y}
                        r={p.node.roles.includes('creator_address') ? 16 : 9}
                        fill={primaryRoleColor(p.node.roles)}
                        opacity={0.9}
                      />
                    ))}
                    <rect
                      x={worldLeft}
                      y={worldTop}
                      width={worldW}
                      height={worldH}
                      fill="rgba(139, 92, 246, 0.14)"
                      stroke="rgba(167, 139, 250, 0.8)"
                      strokeWidth={Math.max(4, bounds.width * 0.012)}
                    />
                  </svg>
                </div>
              </div>

              <div className="graph-legend">
                <span className="graph-legend-item">
                  <span style={{ width: '16px', height: '2.5px', background: '#22d3ee', display: 'inline-block' }} />
                  Verified deposit
                </span>
                <span className="graph-legend-item">
                  <span style={{ width: '16px', height: '2.5px', background: '#a78bfa', display: 'inline-block' }} />
                  Co-signed with creator
                </span>
                <span className="graph-legend-item">
                  <span style={{ width: '16px', borderTop: '2.5px dashed #34d399', display: 'inline-block' }} />
                  Recurring deposit txs
                </span>
                <span className="graph-legend-item">
                  <span style={{ width: '16px', borderTop: '2.5px dotted #94a3b8', display: 'inline-block' }} />
                  Same-slot timing only (not ownership)
                </span>
              </div>
            </div>

            <aside aria-label="Graph selection inspector" className="graph-inspector">
              {selectedEdge ? (
                <>
                  <div>
                    <div className="metric-label">Selected Relationship</div>
                    <div style={{ fontSize: '0.94rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                      {edgeLabel(selectedEdge.kind)}
                    </div>
                    <div style={{ marginTop: '0.28rem' }}>
                      <span className={selectedEdge.kind === 'deposited_to_creator_in_tx' || selectedEdge.kind === 'appears_in_multiple_deposit_txs' ? 'badge badge-verif-rpc' : 'badge badge-neutral'}>
                        {edgeCategoryLabel(selectedEdge.kind)}
                      </span>
                    </div>
                    {selectedEdge.kind === 'same_slot_as' && (
                      <div style={{ marginTop: '0.35rem', fontSize: '0.76rem', color: 'var(--sem-warning-bright)' }}>
                        Same-slot timing is temporal co-occurrence only and does not establish shared ownership or
                        coordination.
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="metric-label">From Wallet</div>
                    <CopyableIdentifier value={selectedEdge.from} kind="address" />
                  </div>
                  <div>
                    <div className="metric-label">To Wallet</div>
                    <CopyableIdentifier value={selectedEdge.to} kind="address" />
                  </div>

                  <div>
                    <div className="metric-label">
                      Supporting Transactions ({selectedEdge.transactionSignatures.length})
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', marginTop: '0.25rem' }}>
                      {selectedEdge.transactionSignatures.map(sig => (
                        <CopyableIdentifier key={sig} value={sig} kind="tx" />
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="metric-label">Supporting Evidence</div>
                    <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', marginTop: '0.28rem' }}>
                      {selectedEdge.evidenceIds.map(renderCitationChip)}
                    </div>
                  </div>
                </>
              ) : selectedNode ? (
                <>
                  <div>
                    <div className="metric-label">Selected Wallet</div>
                    <CopyableIdentifier value={selectedNode.address} kind="address" truncate={false} />
                    {onInspectCapitalFlow && selectedNode.roles.includes('creator_linked_deposit_wallet') && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ marginTop: '0.45rem' }}
                        onClick={() => onInspectCapitalFlow(selectedNode.address)}
                      >
                        Inspect Verified Transfers
                      </button>
                    )}
                  </div>

                  <div>
                    <div className="metric-label">Observed Roles</div>
                    <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', marginTop: '0.25rem' }}>
                      {selectedNode.roles.map(role => (
                        <span key={role} className="badge badge-neutral">
                          {walletRoleLabel(role)}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="metric-label">Evidence Citations ({selectedNode.evidenceIds.length})</div>
                    <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', marginTop: '0.28rem' }}>
                      {selectedNode.evidenceIds.map(renderCitationChip)}
                    </div>
                  </div>

                  <div>
                    <div className="metric-label">Connected Edges ({connectedEdgesForNode.length})</div>
                    {connectedEdgesForNode.length === 0 ? (
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
                        {edgeFilter === 'ALL'
                          ? 'No observed relationships connect this wallet to other nodes.'
                          : 'No relationships match the active edge filter for this wallet.'}
                      </div>
                    ) : (
                      <div
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.38rem',
                          marginTop: '0.3rem',
                          maxHeight: '240px',
                          overflowY: 'auto',
                        }}
                      >
                        {connectedEdgesForNode.slice(0, 30).map(({ edge, index }) => {
                          const counterparty = edge.from === selectedNode.address ? edge.to : edge.from;
                          const dir = edge.from === selectedNode.address ? '→' : '←';
                          return (
                            <button
                              key={index}
                              type="button"
                              className="btn btn-sm"
                              style={{ justifyContent: 'space-between', textAlign: 'left', minHeight: '34px', gap: '0.5rem' }}
                              onClick={() => {
                                setSelectedEdgeIdx(index);
                                setSelectedNodeAddr(null);
                              }}
                            >
                              <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, lineHeight: 1.25 }}>
                                <span style={{ fontSize: '0.74rem', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {edgeLabel(edge.kind)}
                                </span>
                                <span className="mono" style={{ fontSize: '0.67rem', color: 'var(--text-muted)' }}>
                                  {dir} {truncateAddress(counterparty, 4, 4)}
                                </span>
                              </span>
                              <span className="mono" style={{ fontSize: '0.7rem', color: 'var(--violet-bright)', flexShrink: 0 }}>
                                {edge.transactionSignatures.length} tx
                              </span>
                            </button>
                          );
                        })}
                        {connectedEdgesForNode.length > 30 && (
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                            Showing 30 of {connectedEdgesForNode.length} edges — switch to Matrix view for full edge list.
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  Select any wallet node or relationship edge in the canvas to inspect verified roles, transaction
                  signatures, and supporting evidence.
                </div>
              )}
            </aside>
          </div>
        )}
      </div>
    </section>
  );
}
