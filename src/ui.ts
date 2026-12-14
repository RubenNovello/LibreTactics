import * as THREE from 'three';
import { Store } from './store';
import { Renderer2D } from './pitch2d';
import { allCameras, cameraGroups, Renderer3D } from './scene3d';
import { getLang, setLang, t, Lang } from './i18n';
import { ACTION_DIR_COUNT, ACTION_LENS, ACTION_TYPES, makeActionId, parseAction } from './actions';
import {
  AppState,
  DEFAULT_TEAM_COLORS,
  DrawingObject,
  EquipmentKind,
  Keyframe,
  PitchZones,
  PlayerObject,
  SceneObject,
  Sport,
  TeamId,
  ToolKind,
  Vec2,
  makeObject,
  zonesForSport,
  uid
} from './types';
import {
  LibraryEntry,
  DrillNotes,
  SessionBlock,
  SessionPlan,
  deleteFromLibrary,
  exportJpeg,
  exportPdf,
  exportSessionPdf,
  getLogo,
  listLibrary,
  saveDrillFile,
  saveToLibrary,
  setLogo
} from './exporters';
import { Playback, applyKeyframe, captureKeyframe, exportWebM } from './animation';

type Tool =
  | 'select'
  | 'player'
  | 'equipment'
  | 'line'
  | 'dashed'
  | 'curved'
  | 'rect'
  | 'ellipse'
  | 'text';

interface DragState {
  mode: 'move' | 'draw' | 'pan';
  startPos?: Vec2;
  lastPos?: Vec2;
  startPositions?: Map<string, Vec2>;
  drawColor?: string;
}

export class App {
  store: Store;
  r2d: Renderer2D;
  r3d: Renderer3D;
  mode: '2d' | '3d' = '2d';
  tool: Tool = 'select';
  team: TeamId = 'home';
  equipment: EquipmentKind = 'cone';
  selected = new Set<string>();
  clipboard: SceneObject[] = [];
  color = '#ffffff';
  lineWidth = 0.25;
  drag: DragState | null = null;
  playback: Playback | null = null;
  playingFrameRender = false;
  notes: DrillNotes = { name: '', objective: '', description: '', coachingPoints: '', progression: '' };
  private camTab: 'general' | 'close' | 'gk' = 'general';
  private els: Record<string, HTMLElement> = {};
  private toolBtns = new Map<string, HTMLButtonElement>();

  constructor(
    private canvas2d: HTMLCanvasElement,
    private canvas3d: HTMLCanvasElement,
    private root: HTMLElement
  ) {
    this.store = new Store();
    this.r2d = new Renderer2D(canvas2d);
    this.r3d = new Renderer3D(canvas3d);
    this.store.subscribe(() => this.render());
    this.buildUI();
    this.bindCanvasEvents();
    this.bindKeys();
    window.addEventListener('resize', () => this.resize());
    this.resize();
    if (!this.store.loadAutosave()) {
      this.seed();
    }
    this.render();
  }

  private seed(): void {
    const s = this.store.defaultState();
    const a = makeObject({ kind: 'player', team: 'home', label: '7', color: DEFAULT_TEAM_COLORS.home, pos: { x: -20, y: 8 } }) as PlayerObject;
    const b = makeObject({ kind: 'player', team: 'away', label: '4', color: DEFAULT_TEAM_COLORS.away, pos: { x: -10, y: -4 }, rotation: Math.PI }) as PlayerObject;
    const ball = makeObject({ kind: 'equipment', equipment: 'ball', color: '#ffffff', pos: { x: -15, y: 2 } }) as never;
    s.objects = [a, b, ball];
    this.store.replaceState(s);
  }

  // ---------------------------------------------------------------- rendering

  sport(): Sport {
    return this.store.get().pitch.sport ?? 'football';
  }

  applyCam(): void {
    this.r3d.applyCamera(this.store.get().camera, this.sport());
  }

  private fillCameraOptions(): void {
    const camSel = this.els.camSel as HTMLSelectElement | undefined;
    if (!camSel) return;
    const sport = this.sport();
    const groups = cameraGroups(sport);
    const list = this.camTab === 'close' ? groups.close : this.camTab === 'gk' ? groups.gk : groups.general;
    camSel.innerHTML = '';
    for (const p of list) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.label;
      camSel.appendChild(opt);
    }
    const cur = this.store.get().camera;
    if (allCameras(sport).some((p) => p.id === cur)) {
      camSel.value = cur;
    } else {
      this.store.update((s) => {
        s.camera = list[0].id;
      }, { silent: true });
      camSel.value = list[0].id;
      this.applyCam();
    }
  }

  resize(): void {
    this.r2d.resize();
    this.r3d.resize();
    this.r2d.fitToPitch(this.store.get());
    this.applyCam();
    this.render();
  }

  private currentStateForRender(): AppState {
    return this.store.get();
  }

  private lastPitchSig = '';

  render(state?: AppState): void {
    const s = state ?? this.currentStateForRender();
    if (this.mode === '2d') {
      this.canvas2d.style.display = 'block';
      this.canvas3d.style.display = 'none';
      this.r2d.render(s, this.selected);
    } else {
      this.canvas2d.style.display = 'none';
      this.canvas3d.style.display = 'block';
      const sig = JSON.stringify(s.pitch);
      if (sig !== this.lastPitchSig) {
        this.r3d.buildPitch(s);
        this.lastPitchSig = sig;
      }
      this.r3d.syncObjects(s);
      this.r3d.render();
    }
    this.refreshAnimBar();
  }

  // --------------------------------------------------------------------- UI

  private el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, parent?: HTMLElement): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    (parent ?? this.root).appendChild(e);
    return e;
  }

  private buildUI(): void {
    document.querySelectorAll('.animbar, .hint').forEach((el) => el.remove());
    this.root.innerHTML = '';
    this.els = {};
    const lang = getLang();

    const header = this.el('header', 'topbar');
    const brand = this.el('div', 'brand', header);
    brand.innerHTML = `<span class="logo">\u26bd</span> ${t('appName')}`;

    // mode toggle
    const mode = this.el('div', 'seg', header);
    const b2d = this.el('button', 'segbtn' + (this.mode === '2d' ? ' active' : ''), mode);
    b2d.textContent = t('view2d');
    const b3d = this.el('button', 'segbtn' + (this.mode === '3d' ? ' active' : ''), mode);
    b3d.textContent = t('view3d');
    b2d.onclick = () => {
      this.mode = '2d';
      b2d.classList.add('active');
      b3d.classList.remove('active');
      camWrap.style.display = 'none';
      this.render();
    };
    b3d.onclick = () => {
      this.mode = '3d';
      b3d.classList.add('active');
      b2d.classList.remove('active');
      camWrap.style.display = '';
      this.applyCam();
      this.render();
    };

    // camera presets (3D): 51 angles in three tabs
    const camWrap = this.el('div', 'group', header);
    camWrap.style.display = this.mode === '3d' ? '' : 'none';
    const camTabs = this.el('div', 'seg', camWrap);
    const tabBtns: Record<string, HTMLButtonElement> = {};
    for (const [id, label] of [
      ['general', t('camTabGeneral')],
      ['close', t('camTabClose')],
      ['gk', t('camTabGk')]
    ] as const) {
      const tb = this.el('button', 'segbtn' + (this.camTab === id ? ' active' : ''), camTabs);
      tb.textContent = label;
      tb.onclick = () => {
        this.camTab = id;
        for (const [tid, btn] of Object.entries(tabBtns)) btn.classList.toggle('active', tid === id);
        this.fillCameraOptions();
      };
      tabBtns[id] = tb;
    }
    const camSel = document.createElement('select');
    camSel.title = t('camera');
    camWrap.appendChild(camSel);
    this.els.camSel = camSel;
    this.els.camWrap = camWrap;
    this.els.b2d = b2d;
    this.els.b3d = b3d;
    this.fillCameraOptions();
    camSel.onchange = () => {
      this.store.update((s) => {
        s.camera = camSel.value;
      });
      this.applyCam();
      this.render();
    };

    // pitch options
    const pitch = this.el('div', 'group', header);
    const sportSel = this.select(pitch, t('sport'), [
      ['football', t('football')],
      ['volleyball', t('volleyball')],
      ['basketball', t('basketball')]
    ]);
    sportSel.value = this.store.get().pitch.sport ?? 'football';
    sportSel.onchange = () => {
      this.store.update((s) => {
        s.pitch.sport = sportSel.value as Sport;
        if (!zonesForSport(s.pitch.sport).includes(s.pitch.zones)) s.pitch.zones = 'none';
      });
      this.r2d.fitToPitch(this.store.get());
      this.buildUI();
      this.applyCam();
      this.render();
    };
    const variant = this.select(pitch, t('variant'), [
      ['full', t('full')],
      ['half', t('half')],
      ['third', t('third')]
    ]);
    variant.value = this.store.get().pitch.variant;
    variant.onchange = () => {
      this.store.update((s) => {
        s.pitch.variant = variant.value as typeof s.pitch.variant;
      });
      this.r2d.fitToPitch(this.store.get());
      this.render();
    };
    const zoneLabel: Record<PitchZones, string> = {
      none: t('zonesNone'),
      three: t('threeZones'),
      four: t('fourZones'),
      halfspaces: t('halfspaces'),
      positional: t('positional'),
      attack: t('zonesAttack'),
      positions: t('zonesPositions'),
      halves: t('zonesHalves'),
      keys: t('zonesKeys')
    };
    const zones = this.select(
      pitch,
      t('zones'),
      zonesForSport(this.sport()).map((z) => [z, zoneLabel[z]] as [string, string])
    );
    zones.value = this.store.get().pitch.zones;
    zones.onchange = () => {
      this.store.update((s) => {
        s.pitch.zones = zones.value as typeof s.pitch.zones;
      });
    };
    const style = this.select(pitch, t('style'), [
      ['grass-stripes', t('grassStripes')],
      ['grass', t('grass')],
      ['white', t('white')]
    ]);
    style.value = this.store.get().pitch.style;
    style.onchange = () => {
      this.store.update((s) => {
        s.pitch.style = style.value as typeof s.pitch.style;
      });
    };
    for (const [key, labelKey] of [
      ['showLines', 'showLines'],
      ['showGoals', 'showGoals']
    ] as const) {
      const cb = document.createElement('label');
      cb.className = 'check';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = this.store.get().pitch[key];
      input.onchange = () => {
        this.store.update((s) => {
          s.pitch[key] = input.checked;
        });
      };
      cb.appendChild(input);
      cb.append(t(labelKey));
      pitch.appendChild(cb);
    }

    // actions
    const actions = this.el('div', 'group', header);
    this.iconBtn(actions, '\u21b6', t('undo'), () => this.store.undo());
    this.iconBtn(actions, '\u21b7', t('redo'), () => this.store.redo());
    this.textBtn(actions, t('save'), () => {
      saveDrillFile(this.store, this.notes.name);
    });
    this.textBtn(actions, t('open'), () => this.openFile());
    this.textBtn(actions, t('exportJpeg'), () => this.exportImage());
    this.textBtn(actions, t('exportPdf'), () => this.exportDrillPdf());
    this.textBtn(actions, t('logo'), () => this.openLogoModal());
    this.textBtn(actions, t('library'), () => this.openLibrary());
    this.textBtn(actions, t('sessionPlanner'), () => this.openSessionPlanner());
    this.textBtn(actions, t('clearAll'), () => {
      if (confirm(t('confirmClear'))) {
        this.store.update((s) => {
          s.objects = [];
          s.keyframes = [];
        });
      }
    });

    const langSel = this.select(actions, t('language'), [
      ['it', 'Italiano'],
      ['en', 'English']
    ]);
    langSel.value = lang;
    langSel.onchange = () => {
      setLang(langSel.value as Lang);
      const state = this.store.get();
      this.buildUI();
      this.store.replaceState(state);
    };

    // main area
    const main = this.el('main', 'main');
    const toolbar = this.el('aside', 'toolbar', main);
    this.buildToolbar(toolbar);
    const stage = this.el('div', 'stage', main);
    stage.appendChild(this.canvas2d);
    stage.appendChild(this.canvas3d);
    const zoom = this.el('div', 'zoombar', stage);
    this.iconBtn(zoom, '+', 'Zoom +', () => this.zoomBy(1.2));
    this.iconBtn(zoom, '\u2212', 'Zoom \u2212', () => this.zoomBy(1 / 1.2));
    this.iconBtn(zoom, '\u26f6', 'Fit', () => {
      this.r2d.fitToPitch(this.store.get());
      this.render();
    });
    const props = this.el('aside', 'props', main);
    this.buildProps(props);

    // animation bar
    const anim = this.el('footer', 'animbar');
    this.buildAnimBar(anim);
    document.body.appendChild(anim);

    const hint = this.el('div', 'hint');
    hint.textContent = t('keyboardHint');
    document.body.appendChild(hint);
  }

  private select(parent: HTMLElement, title: string, options: Array<[string, string]>): HTMLSelectElement {
    const sel = document.createElement('select');
    sel.title = title;
    for (const [v, label] of options) {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = label;
      sel.appendChild(o);
    }
    parent.appendChild(sel);
    return sel;
  }

  private iconBtn(parent: HTMLElement, glyph: string, title: string, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.className = 'ibtn';
    b.textContent = glyph;
    b.title = title;
    b.onclick = onClick;
    parent.appendChild(b);
    return b;
  }

  private textBtn(parent: HTMLElement, label: string, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.className = 'tbtn';
    b.textContent = label;
    b.onclick = onClick;
    parent.appendChild(b);
    return b;
  }

  private activateTool(tool: Tool, eq?: EquipmentKind): void {
    this.tool = tool;
    if (eq) this.equipment = eq;
    const activeKey = tool === 'equipment' ? `eq:${this.equipment}` : tool;
    for (const [key, btn] of this.toolBtns) {
      btn.classList.toggle('active', key === activeKey);
    }
  }

  private buildToolbar(toolbar: HTMLElement): void {
    toolbar.innerHTML = '';
    this.toolBtns.clear();
    const title = this.el('div', 'panel-title', toolbar);
    title.textContent = t('properties');

    const grid = this.el('div', 'tools-grid', toolbar);
    const tools: Array<[Tool, string, string]> = [
      ['select', '\u2b1a', t('select')],
      ['player', '\ud83d\udeb9', t('player')],
      ['line', '\u2014', t('line')],
      ['dashed', '╌', t('dashedLine')],
      ['curved', '\u2937', t('curvedLine')],
      ['rect', '\u25ad', t('rect')],
      ['ellipse', '\u25ef', t('ellipse')],
      ['text', 'T', t('text')]
    ];
    for (const [tool, glyph, label] of tools) {
      const b = document.createElement('button');
      b.className = 'tool' + (tool === this.tool ? ' active' : '');
      b.innerHTML = `<span>${glyph}</span><small>${label}</small>`;
      b.onclick = () => this.activateTool(tool);
      this.toolBtns.set(tool, b);
      grid.appendChild(b);
    }

    const eqGrid = this.el('div', 'tools-grid', toolbar);
    const equipment: Array<[EquipmentKind, string, string]> = [
      ['cone', '\u25b2', t('cone')],
      ['ball', '\u26bd', t('ball')],
      ['goal', '\ud83e\udd45', t('goal')],
      ['mannequin', '\ud83e\uddcd', t('mannequin')],
      ['pole', '\u2758', t('pole')],
      ['bench', '\u25ac', t('bench')]
    ];
    for (const [eq, glyph, label] of equipment) {
      const b = document.createElement('button');
      b.className = 'tool' + (this.tool === 'equipment' && this.equipment === eq ? ' active' : '');
      b.innerHTML = `<span>${glyph}</span><small>${label}</small>`;
      b.onclick = () => this.activateTool('equipment', eq);
      this.toolBtns.set(`eq:${eq}`, b);
      eqGrid.appendChild(b);
    }

    const teams = this.el('div', 'team-row', toolbar);
    for (const team of ['home', 'away', 'gk', 'neutral'] as TeamId[]) {
      const b = document.createElement('button');
      b.className = 'team-dot' + (this.team === team ? ' active' : '');
      b.style.background = DEFAULT_TEAM_COLORS[team];
      b.title = t(team);
      b.onclick = () => {
        this.team = team;
        teams.querySelectorAll('.team-dot').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
      };
      teams.appendChild(b);
    }

    const colors = this.el('div', 'swatches', toolbar);
    for (const c of ['#ffffff', '#e02020', '#2064e0', '#f0a020', '#40b060', '#111111', '#ffdd00', '#cc44ff']) {
      const s = document.createElement('button');
      s.className = 'swatch' + (this.color === c ? ' active' : '');
      s.style.background = c;
      s.onclick = () => {
        this.color = c;
        colors.querySelectorAll('.swatch').forEach((x) => x.classList.remove('active'));
        s.classList.add('active');
        if (this.selected.size > 0) {
          this.store.update((st) => {
            for (const o of st.objects) if (this.selected.has(o.id)) o.color = c;
          });
        }
      };
      colors.appendChild(s);
    }

    const widthRow = this.el('label', 'row', toolbar);
    widthRow.innerHTML = `<small>${t('lineWidth')}</small>`;
    const width = document.createElement('input');
    width.type = 'range';
    width.min = '0.1';
    width.max = '0.8';
    width.step = '0.05';
    width.value = String(this.lineWidth);
    width.oninput = () => {
      this.lineWidth = Number(width.value);
      if (this.selected.size > 0) {
        this.store.update((st) => {
          for (const o of st.objects) {
            if (this.selected.has(o.id) && o.kind === 'drawing') o.lineWidth = this.lineWidth;
          }
        });
      }
    };
    widthRow.appendChild(width);
  }

  private buildProps(props: HTMLElement): void {
    props.innerHTML = '';
    const title = this.el('div', 'panel-title', props);
    title.textContent = t('properties');
    const body = this.el('div', 'props-body', props);

    const sel = [...this.selected].map((id) => this.store.getObject(id)).filter((o): o is SceneObject => !!o);
    if (sel.length === 0) {
      body.innerHTML = `<p class="muted">${t('noSelection')}</p>`;
      // drill notes
      const hr = this.el('div', 'hr', body);
      void hr;
      const nTitle = this.el('div', 'panel-title', body);
      nTitle.textContent = t('notes');
      const mkField = (label: string, key: keyof DrillNotes, rows = 2): void => {
        const lab = this.el('label', 'field', body);
        lab.append(label);
        const ta = document.createElement('textarea');
        ta.rows = rows;
        ta.value = this.notes[key];
        ta.oninput = () => {
          this.notes[key] = ta.value;
        };
        lab.appendChild(ta);
      };
      const nameLab = this.el('label', 'field', body);
      nameLab.append(t('sessionTitle'));
      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.value = this.notes.name;
      nameInput.oninput = () => {
        this.notes.name = nameInput.value;
      };
      nameLab.appendChild(nameInput);
      mkField(t('objective'), 'objective');
      mkField(t('description'), 'description', 3);
      mkField(t('coachingPoints'), 'coachingPoints', 2);
      mkField(t('progression'), 'progression', 2);
      return;
    }

    const o = sel[0];
    const many = sel.length > 1;

    if (o.kind === 'player' && !many) {
      const lab = this.el('label', 'field', body);
      lab.append(t('label'));
      const input = document.createElement('input');
      input.type = 'text';
      input.value = o.label;
      input.oninput = () => {
        const v = input.value;
        this.store.update((st) => {
          const p = st.objects.find((x) => x.id === o.id);
          if (p && p.kind === 'player') p.label = v;
        });
      };
      lab.appendChild(input);

      const teamLab = this.el('label', 'field', body);
      teamLab.append(t('team'));
      const teamSel = this.select(teamLab, t('team'), [
        ['home', t('home')],
        ['away', t('away')],
        ['gk', t('gk')],
        ['neutral', t('neutral')]
      ]);
      teamSel.value = o.team;
      teamSel.onchange = () => {
        this.store.update((st) => {
          const p = st.objects.find((x) => x.id === o.id);
          if (p && p.kind === 'player') {
            p.team = teamSel.value as TeamId;
            p.color = DEFAULT_TEAM_COLORS[teamSel.value as TeamId];
          }
        });
      };
    }

    if (o.kind === 'player' && !many) {
      const act = parseAction(o.action, o.rotation);
      const typeVal = act && ACTION_TYPES.some((x) => x.id === act.type) ? act.type : '';
      const dirVal = act
        ? ((Math.round(act.angle / (Math.PI / 4)) % ACTION_DIR_COUNT) + ACTION_DIR_COUNT) % ACTION_DIR_COUNT
        : 0;
      const lenVal = act ? Math.max(0, ACTION_LENS.findIndex((l) => Math.abs(l - act.len) < 0.01)) : 0;

      const typeLab = this.el('label', 'field', body);
      typeLab.append(t('action'));
      const typeSel = this.select(typeLab, t('action'), [
        ['', t('noAction')],
        ...ACTION_TYPES.map((a) => [a.id, t(a.labelKey)] as [string, string])
      ]);
      typeSel.value = typeVal;
      const dirLab = this.el('label', 'field', body);
      dirLab.append(t('actDir'));
      const dirSel = this.select(
        dirLab,
        t('actDir'),
        Array.from({ length: ACTION_DIR_COUNT }, (_, i) => [String(i), t(`dir${i}`)] as [string, string])
      );
      dirSel.value = String(dirVal);
      const lenLab = this.el('label', 'field', body);
      lenLab.append(t('actLen'));
      const lenSel = this.select(
        lenLab,
        t('actLen'),
        ACTION_LENS.map((_, i) => [String(i), t(i === 0 ? 'lenShort' : i === 1 ? 'lenMedium' : 'lenLong')] as [string, string])
      );
      lenSel.value = String(Math.max(0, lenVal));

      const applyAction = (): void => {
        this.store.update((st) => {
          const p = st.objects.find((x) => x.id === o.id);
          if (!p || p.kind !== 'player') return;
          p.action = typeSel.value ? makeActionId(typeSel.value, Number(dirSel.value), Number(lenSel.value)) : '';
        });
      };
      typeSel.onchange = applyAction;
      dirSel.onchange = applyAction;
      lenSel.onchange = applyAction;
    }

    if (o.kind !== 'drawing' && !many) {
      const rot = this.sliderRow(body, t('rotation'), -180, 180, Math.round((o.rotation * 180) / Math.PI), (v) => {
        this.store.update((st) => {
          const x = st.objects.find((y) => y.id === o.id);
          if (x) x.rotation = (v * Math.PI) / 180;
        });
      });
      void rot;
      const sc = this.sliderRow(body, t('scale'), 0.4, 3, o.scale, (v) => {
        this.store.update((st) => {
          const x = st.objects.find((y) => y.id === o.id);
          if (x) x.scale = v;
        });
      });
      void sc;
    }

    if (o.kind === 'drawing' && !many) {
      if (o.tool === 'text') {
        const lab = this.el('label', 'field', body);
        lab.append(t('text'));
        const input = document.createElement('input');
        input.type = 'text';
        input.value = o.text;
        input.oninput = () => {
          const v = input.value;
          this.store.update((st) => {
            const d = st.objects.find((x) => x.id === o.id);
            if (d && d.kind === 'drawing') d.text = v;
          });
        };
        lab.appendChild(input);
      }
      if (o.tool === 'line' || o.tool === 'dashed' || o.tool === 'curved') {
        for (const [key, labelKey] of [
          ['dashed', 'dashedLine'],
          ['arrowStart', 'line'],
          ['arrowEnd', 'line'],
          ['fill', 'line']
        ] as const) {
          if (key === 'dashed' && o.tool === 'curved') continue;
          if (key !== 'dashed' && key !== 'fill' && !key.startsWith('arrow')) continue;
          const cb = document.createElement('label');
          cb.className = 'check';
          const input = document.createElement('input');
          input.type = 'checkbox';
          if (key === 'arrowStart') input.checked = o.arrowStart;
          else if (key === 'arrowEnd') input.checked = o.arrowEnd;
          else if (key === 'fill') input.checked = o.fill;
          else input.checked = o.dashed;
          const apply = (v: boolean): void => {
            this.store.update((st) => {
              const d = st.objects.find((x) => x.id === o.id);
              if (d && d.kind === 'drawing') {
                if (key === 'arrowStart') d.arrowStart = v;
                else if (key === 'arrowEnd') d.arrowEnd = v;
                else if (key === 'fill') d.fill = v;
                else d.dashed = v;
              }
            });
          };
          input.onchange = () => apply(input.checked);
          cb.appendChild(input);
          cb.append(labelKey === 'dashedLine' ? t('dashedLine') : key === 'arrowStart' ? '\u2190' : key === 'arrowEnd' ? '\u2192' : t('rect'));
          body.appendChild(cb);
        }
      }
    }

    const btns = this.el('div', 'btn-row', body);
    this.textBtn(btns, t('duplicate'), () => this.duplicateSelection());
    this.textBtn(btns, t('lock') + (o.locked ? ' \u2713' : ''), () => {
      this.store.update((st) => {
        for (const x of st.objects) if (this.selected.has(x.id)) x.locked = !x.locked;
      });
    });
    this.textBtn(btns, t('delete'), () => this.deleteSelection());
  }

  private sliderRow(parent: HTMLElement, label: string, min: number, max: number, value: number, onInput: (v: number) => void): HTMLInputElement {
    const lab = this.el('label', 'row', parent);
    lab.innerHTML = `<small>${label}</small>`;
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String((max - min) / 100);
    input.value = String(value);
    input.oninput = () => onInput(Number(input.value));
    lab.appendChild(input);
    return input;
  }

  private buildAnimBar(bar: HTMLElement): void {
    bar.innerHTML = '';
    const title = this.el('div', 'anim-title', bar);
    title.textContent = t('animation');
    const frames = this.el('div', 'frames', bar);
    frames.id = 'frames';
    const controls = this.el('div', 'anim-controls', bar);
    this.els.frames = frames;
    this.textBtn(controls, `+ ${t('addKeyframe')}`, () => {
      this.store.update((s) => {
        s.keyframes.push(captureKeyframe(s));
      });
    });
    const play = this.textBtn(controls, '\u25b6 ' + t('play'), () => this.togglePlay());
    this.els.playBtn = play;
    const speed = this.select(controls, t('speed'), [
      ['0.5', '0.5\u00d7'],
      ['1', '1\u00d7'],
      ['1.5', '1.5\u00d7'],
      ['2', '2\u00d7']
    ]);
    speed.value = '1';
    const loop = document.createElement('label');
    loop.className = 'check';
    const loopCb = document.createElement('input');
    loopCb.type = 'checkbox';
    loopCb.checked = true;
    loop.appendChild(loopCb);
    loop.append(t('loop'));
    controls.appendChild(loop);
    this.textBtn(controls, t('exportVideo'), async () => {
      const state = this.store.get();
      if (state.keyframes.length < 2) {
        alert(t('addKeyframe'));
        return;
      }
      const canvas = this.mode === '3d' ? this.canvas3d : this.canvas2d;
      const render = (s: AppState): void => this.render(s);
      await exportWebM(canvas, state, render, Number(speed.value), loopCb.checked, 2, getLogo());
    });
  }

  private refreshAnimBar(): void {
    const frames = this.els.frames;
    if (!frames) return;
    frames.innerHTML = '';
    const kfs = this.store.get().keyframes;
    kfs.forEach((kf, i) => {
      const chip = document.createElement('button');
      chip.className = 'frame-chip';
      chip.textContent = `${i + 1}`;
      chip.title = `${t('frame')} ${i + 1}`;
      chip.onclick = () => {
        const s = this.store.get();
        const applied = applyKeyframe(s, kf);
        this.store.replaceState(applied);
      };
      chip.oncontextmenu = (e) => {
        e.preventDefault();
        if (confirm(t('confirmDeleteFrame'))) {
          this.store.update((s) => {
            s.keyframes.splice(i, 1);
          });
        }
      };
      frames.appendChild(chip);
    });
  }

  private togglePlay(): void {
    if (this.playback?.playing) {
      this.playback.stop();
      this.playback = null;
      if (this.els.playBtn) this.els.playBtn.textContent = '\u25b6 ' + t('play');
      this.render();
      return;
    }
    const state = this.store.get();
    if (state.keyframes.length < 2) {
      alert(t('addKeyframe'));
      return;
    }
    this.playback = new Playback(state, (s) => this.render(s), {
      speed: 1,
      loop: false,
      onFinish: () => {
        if (this.els.playBtn) this.els.playBtn.textContent = '\u25b6 ' + t('play');
        this.render();
      }
    });
    if (this.els.playBtn) this.els.playBtn.textContent = '\u23f8 ' + t('stop');
    this.playback.start();
  }

  // ------------------------------------------------------------- interactions

  private bindCanvasEvents(): void {
    const cvs = (): HTMLCanvasElement => (this.mode === '3d' ? this.canvas3d : this.canvas2d);
    const toWorld = (e: PointerEvent): Vec2 => {
      if (this.mode === '3d') {
        const p = this.r3d.groundPoint(e.clientX, e.clientY);
        return p ?? { x: 0, y: 0 };
      }
      const rect = this.canvas2d.getBoundingClientRect();
      return this.r2d.screenToWorld({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    };

    const canvases = [this.canvas2d, this.canvas3d];
    let drawingPoints: Vec2[] = [];
    let ghost: Partial<DrawingObject> | undefined;

    for (const canvas of canvases) canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      const world = toWorld(e);
      if (e.button === 1 || e.button === 2 || (e.button === 0 && this.tool === 'select' && e.altKey)) {
        this.drag = { mode: 'pan', lastPos: { x: e.clientX, y: e.clientY } };
        return;
      }
      if (e.button !== 0) return;

      if (this.tool === 'select') {
        if (this.mode === '3d') {
          const hit = this.r3d.pick(e.clientX, e.clientY);
          this.handleSelectClick(hit?.id, e.shiftKey);
        } else {
          const hit = this.r2d.hitTest(this.store.get(), world);
          this.handleSelectClick(hit?.id, e.shiftKey);
        }
        const startPositions = new Map<string, Vec2>();
        for (const id of this.selected) {
          const o = this.store.getObject(id);
          if (o) startPositions.set(id, { ...o.pos });
        }
        this.drag = { mode: 'move', startPos: world, startPositions };
        this.buildPropsIntoPropsPanel();
        return;
      }

      if (this.tool === 'player') {
        const colors = DEFAULT_TEAM_COLORS;
        const obj = makeObject({
          kind: 'player',
          team: this.team,
          label: '',
          color: colors[this.team],
          pos: world
        }) as PlayerObject;
        this.store.add(obj);
        this.selected = new Set([obj.id]);
        this.buildPropsIntoPropsPanel();
        this.activateTool('select');
        return;
      }

      if (this.tool === 'equipment') {
        const obj = makeObject({
          kind: 'equipment',
          equipment: this.equipment,
          label: '',
          color: this.equipment === 'ball' ? '#ffffff' : '#e02020',
          pos: world
        });
        this.store.add(obj);
        this.selected = new Set([obj.id]);
        this.buildPropsIntoPropsPanel();
        this.activateTool('select');
        return;
      }

      if (this.tool === 'text') {
        const text = prompt(t('typePrompt'));
        if (text) {
          const obj = makeObject({
            kind: 'drawing',
            tool: 'text',
            text,
            color: this.color,
            pos: world,
            scale: 1
          });
          this.store.add(obj);
        }
        this.activateTool('select');
        return;
      }

      // drawing tools
      this.drag = { mode: 'draw', startPos: world, drawColor: this.color };
      drawingPoints = [world, world];
      if (this.tool === 'rect' || this.tool === 'ellipse') {
        ghost = { tool: this.tool as ToolKind, points: drawingPoints, color: this.color, lineWidth: this.lineWidth, dashed: false, arrowStart: false, arrowEnd: false, curved: false, fill: true, text: '' };
      } else {
        ghost = { tool: this.tool === 'dashed' ? 'line' : (this.tool as ToolKind), points: drawingPoints, color: this.color, lineWidth: this.lineWidth, dashed: this.tool === 'dashed', arrowStart: this.tool === 'curved' ? false : true, arrowEnd: true, curved: this.tool === 'curved', fill: false, text: '' };
      }
    });

    for (const canvas of canvases) canvas.addEventListener('pointermove', (e) => {
      if (!this.drag) return;
      const world = toWorld(e);
      if (this.drag.mode === 'pan') {
        if (this.mode === '2d') {
          const dx = e.clientX - (this.drag.lastPos?.x ?? e.clientX);
          const dy = e.clientY - (this.drag.lastPos?.y ?? e.clientY);
          this.r2d.pan(dx, dy);
          this.render();
        }
        this.drag.lastPos = { x: e.clientX, y: e.clientY };
        return;
      }
      if (this.drag.mode === 'move') {
        const dx = world.x - (this.drag.startPos?.x ?? 0);
        const dy = world.y - (this.drag.startPos?.y ?? 0);
        this.store.update(
          (s) => {
            for (const o of s.objects) {
              const start = this.drag?.startPositions?.get(o.id);
              if (start) o.pos = { x: start.x + dx, y: start.y + dy };
            }
          },
          { silent: false }
        );
        return;
      }
      if (this.drag.mode === 'draw') {
        drawingPoints[drawingPoints.length - 1] = world;
        if (ghost && (ghost.tool === 'line' || ghost.tool === 'curved')) {
          // freehand: add intermediate points while moving
          if (drawingPoints.length < 40 && (this.tool === 'curved' || drawingPoints.length < 3)) {
            drawingPoints.splice(drawingPoints.length - 1, 0, world);
          }
        }
        if (this.mode === '2d' && ghost) {
          this.r2d.render(this.store.get(), this.selected, ghost as Partial<DrawingObject> & { points: Vec2[] });
        } else {
          this.renderPreview3d(ghost);
        }
      }
    });

    for (const canvas of canvases) canvas.addEventListener('pointerup', () => {
      if (this.drag?.mode === 'draw') {
        const pts = drawingPoints.filter((p, i) => i === 0 || Math.hypot(p.x - drawingPoints[i - 1].x, p.y - drawingPoints[i - 1].y) > 0.05);
        if (pts.length >= 2 && Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) > 0.4) {
          const tool = this.tool;
          const obj = makeObject({
            kind: 'drawing',
            tool: tool === 'dashed' ? 'line' : (tool as ToolKind),
            points: pts,
            color: this.drag.drawColor ?? this.color,
            dashed: tool === 'dashed',
            arrowStart: tool !== 'rect' && tool !== 'ellipse',
            arrowEnd: tool === 'line' || tool === 'dashed' || tool === 'curved',
            curved: tool === 'curved',
            lineWidth: this.lineWidth,
            fill: tool === 'rect' || tool === 'ellipse',
            text: '',
            pos: { x: 0, y: 0 }
          });
          this.store.add(obj);
        }
        ghost = undefined;
        this.render();
      }
      this.drag = null;
    });

    for (const canvas of canvases) canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    for (const canvas of canvases) canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.mode === '2d') {
        const rect = this.canvas2d.getBoundingClientRect();
        this.r2d.setZoom(this.r2d.getScale() * (e.deltaY < 0 ? 1.12 : 1 / 1.12), {
          x: e.clientX - rect.left,
          y: e.clientY - rect.top
        });
        this.render();
      } else {
        const cam = this.r3d.camera;
        const dir = cam.getWorldDirection(new THREE.Vector3());
        cam.position.addScaledVector(dir, e.deltaY < 0 ? 4 : -4);
        this.r3d.render();
      }
    });
  }

  private renderPreview3d(_ghost: unknown): void {
    this.render();
  }

  private buildPropsIntoPropsPanel(): void {
    const panel = this.root.querySelector('.props');
    if (panel) this.buildProps(panel as HTMLElement);
  }

  private handleSelectClick(id: string | undefined, additive: boolean): void {
    if (!id) {
      if (!additive) this.selected.clear();
    } else if (additive) {
      if (this.selected.has(id)) this.selected.delete(id);
      else this.selected.add(id);
    } else {
      this.selected = new Set([id]);
    }
  }

  private zoomBy(f: number): void {
    if (this.mode === '2d') {
      this.r2d.setZoom(this.r2d.getScale() * f);
      this.render();
    } else {
      const cam = this.r3d.camera;
      const dir = cam.getWorldDirection(new THREE.Vector3());
      cam.position.addScaledVector(dir, f > 1 ? -4 : 4);
      this.r3d.render();
    }
  }

  private deleteSelection(): void {
    if (this.selected.size === 0) return;
    this.store.update((s) => {
      s.objects = s.objects.filter((o) => !this.selected.has(o.id));
      for (const kf of s.keyframes) {
        for (const id of this.selected) delete kf.positions[id];
      }
    });
    this.selected.clear();
    this.buildPropsIntoPropsPanel();
  }

  private duplicateSelection(): void {
    if (this.selected.size === 0) return;
    const copies: string[] = [];
    this.store.update((s) => {
      for (const o of s.objects) {
        if (!this.selected.has(o.id)) continue;
        const copy = JSON.parse(JSON.stringify(o)) as SceneObject;
        copy.id = uid();
        copy.pos = { x: copy.pos.x + 2, y: copy.pos.y + 2 };
        copy.locked = false;
        s.objects.push(copy);
        copies.push(copy.id);
      }
    });
    this.selected = new Set(copies);
    this.buildPropsIntoPropsPanel();
  }

  private bindKeys(): void {
    window.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName?.match(/INPUT|TEXTAREA|SELECT/)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key === 'z') {
        e.preventDefault();
        e.shiftKey ? this.store.redo() : this.store.undo();
      } else if (mod && e.key === 'y') {
        e.preventDefault();
        this.store.redo();
      } else if (mod && e.key === 'c') {
        this.clipboard = [...this.selected].map((id) => this.store.getObject(id)).filter((o): o is SceneObject => !!o).map((o) => JSON.parse(JSON.stringify(o)) as SceneObject);
      } else if (mod && e.key === 'v') {
        const ids: string[] = [];
        this.store.update((s) => {
          for (const o of this.clipboard) {
            const copy = JSON.parse(JSON.stringify(o)) as SceneObject;
            copy.id = uid();
            copy.pos = { x: copy.pos.x + 2, y: copy.pos.y + 2 };
            s.objects.push(copy);
            ids.push(copy.id);
          }
        });
        if (ids.length > 0) {
          this.selected = new Set(ids);
          this.buildPropsIntoPropsPanel();
        }
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        this.deleteSelection();
      } else if (e.key === 'Escape') {
        this.selected.clear();
        this.buildPropsIntoPropsPanel();
      }
    });
  }

  // ------------------------------------------------------------------ exports

  private async exportImage(): Promise<void> {
    this.render();
    const canvas = this.mode === '3d' ? this.canvas3d : this.canvas2d;
    await exportJpeg(canvas, this.notes.name || 'libretactics', true);
  }

  private async exportDrillPdf(): Promise<void> {
    this.render();
    const canvas = this.mode === '3d' ? this.canvas3d : this.canvas2d;
    const meta = { coach: '', team: '', date: new Date().toLocaleDateString(getLang() === 'it' ? 'it-IT' : 'en-GB') };
    await exportPdf(canvas, this.notes, meta, true);
  }

  private openLogoModal(): void {
    const modal = this.modal(t('logo'));
    const hint = this.el('p', 'muted', modal.body);
    hint.textContent = t('logoHint');
    const preview = this.el('img', 'logo-preview', modal.body);
    const cur = getLogo();
    if (cur) preview.src = cur;
    else preview.style.display = 'none';
    const foot = this.el('div', 'btn-row', modal.body);
    this.textBtn(foot, t('logoUpload'), () => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/png,image/jpeg,image/webp,image/svg+xml';
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return;
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const fr = new FileReader();
          fr.onload = () => resolve(String(fr.result));
          fr.onerror = () => reject(fr.error);
          fr.readAsDataURL(file);
        });
        setLogo(dataUrl);
        preview.src = dataUrl;
        preview.style.display = '';
      };
      input.click();
    });
    this.textBtn(foot, t('logoRemove'), () => {
      setLogo(null);
      preview.style.display = 'none';
    });
  }

  private openFile(): void {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,.libretactics.json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      const ok = this.store.loadSerialized(await file.text());
      alert(ok ? t('openOk') : t('loadError'));
      if (ok) {
        this.selected.clear();
        this.buildPropsIntoPropsPanel();
        this.fillCameraOptions();
        this.r2d.fitToPitch(this.store.get());
        this.applyCam();
        this.render();
      }
    };
    input.click();
  }

  // ----------------------------------------------------------------- library

  private openLibrary(): void {
    const modal = this.modal(t('library'));
    const list = this.el('div', 'lib-list', modal.body);
    const renderList = (): void => {
      list.innerHTML = '';
      const entries = listLibrary();
      if (entries.length === 0) {
        list.innerHTML = `<p class="muted">\u2014</p>`;
      }
      for (const entry of entries as LibraryEntry[]) {
        const row = this.el('div', 'lib-row', list);
        const name = this.el('div', 'lib-name', row);
        name.textContent = entry.name || t('untitled');
        const btns = this.el('div', 'lib-btns', row);
        this.textBtn(btns, t('open'), () => {
          if (this.store.loadSerialized(entry.json)) {
            this.render();
            modal.close();
          } else alert(t('loadError'));
        });
        this.textBtn(btns, t('delete'), () => {
          deleteFromLibrary(entry.id);
          renderList();
        });
      }
    };
    renderList();
    const foot = this.el('div', 'modal-foot', modal.body);
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.placeholder = t('sessionTitle');
    foot.appendChild(nameInput);
    this.textBtn(foot, t('saveToLibrary'), () => {
      this.render();
      const canvas = this.mode === '3d' ? this.canvas3d : this.canvas2d;
      saveToLibrary(nameInput.value || t('untitled'), this.store, canvas.toDataURL('image/jpeg', 0.4));
      renderList();
    });
  }

  // --------------------------------------------------------- session planner

  private openSessionPlanner(): void {
    const modal = this.modal(t('sessionPlanner'));
    const meta = this.el('div', 'session-meta', modal.body);
    const fields: Array<[string, string]> = [
      ['title', t('sessionTitle')],
      ['coach', t('coach')],
      ['team', t('team')],
      ['date', t('sessionDate')]
    ];
    const values: Record<string, string> = {
      title: '',
      coach: '',
      team: '',
      date: new Date().toISOString().slice(0, 10)
    };
    for (const [key, label] of fields) {
      const lab = this.el('label', 'field', meta);
      lab.append(label);
      const input = document.createElement('input');
      input.type = key === 'date' ? 'date' : 'text';
      input.value = values[key];
      input.oninput = () => {
        values[key] = input.value;
      };
      lab.appendChild(input);
    }

    const drillList = this.el('div', 'session-drills', modal.body);
    const picked: Array<{ entry: LibraryEntry; block: SessionBlock }> = [];

    const renderDrills = (): void => {
      drillList.innerHTML = '';
      const entries = listLibrary();
      const title = this.el('div', 'panel-title', drillList);
      title.textContent = t('library');
      if (entries.length === 0) drillList.innerHTML += `<p class="muted">\u2014</p>`;
      for (const entry of entries) {
        const row = this.el('div', 'lib-row', drillList);
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.style.marginRight = '8px';
        const name = this.el('div', 'lib-name', row);
        name.textContent = entry.name || t('untitled');
        row.prepend(cb);
        const btns = this.el('div', 'lib-btns', row);
        const notesBtn = this.textBtn(btns, t('notes'), () => {
          this.editBlockNotes(entry, picked);
        });
        void notesBtn;
        cb.onchange = () => {
          if (cb.checked) {
            const block = this.blockFromEntry(entry);
            picked.push({ entry, block });
          } else {
            const i = picked.findIndex((p) => p.entry.id === entry.id);
            if (i >= 0) picked.splice(i, 1);
          }
        };
      }
      const info = this.el('div', 'muted', drillList);
      info.textContent = `${picked.length}`;
    };
    renderDrills();

    const foot = this.el('div', 'modal-foot', modal.body);
    this.textBtn(foot, t('exportPdf'), async () => {
      this.render();
      const canvas = this.mode === '3d' ? this.canvas3d : this.canvas2d;
      if (this.notes.name) {
        const block = this.blockFromCurrent();
        picked.push({ entry: { id: 'current', name: this.notes.name, savedAt: '', json: '' }, block });
      }
      const session: SessionPlan = {
        title: values.title,
        coach: values.coach,
        team: values.team,
        date: values.date,
        blocks: picked.map((p) => p.block)
      };
      if (session.blocks.length === 0) {
        // fall back to current drill only
        session.blocks = [this.blockFromCurrent()];
      }
      await exportSessionPdf(session);
      modal.close();
    });
  }

  private editBlockNotes(entry: LibraryEntry, picked: Array<{ entry: LibraryEntry; block: SessionBlock }>): void {
    let item = picked.find((p) => p.entry.id === entry.id);
    if (!item) {
      item = { entry, block: this.blockFromEntry(entry) };
      picked.push(item);
    }
    const modal = this.modal(`${t('notes')} \u2014 ${entry.name || t('untitled')}`);
    const mk = (label: string, key: keyof DrillNotes, rows = 2): void => {
      const lab = this.el('label', 'field', modal.body);
      lab.append(label);
      const ta = document.createElement('textarea');
      ta.rows = rows;
      ta.value = item.block[key];
      ta.oninput = () => {
        item.block[key] = ta.value;
      };
      lab.appendChild(ta);
    };
    mk(t('objective'), 'objective');
    mk(t('description'), 'description', 3);
    mk(t('coachingPoints'), 'coachingPoints', 2);
    mk(t('progression'), 'progression', 2);
  }

  private blockFromEntry(entry: LibraryEntry): SessionBlock {
    // render stored drill to an offscreen 2D canvas
    const off = document.createElement('canvas');
    off.width = 1400;
    off.height = 1000;
    try {
      const data = JSON.parse(entry.json) as { state?: AppState };
      const state = data.state;
      if (state) {
        const r = new Renderer2D(off);
        r.resize();
        r.fitToPitch(state, 40);
        r.render(state, new Set());
      }
    } catch {
      /* ignore */
    }
    return {
      name: entry.name,
      objective: '',
      description: '',
      coachingPoints: '',
      progression: '',
      imageDataUrl: off.toDataURL('image/jpeg', 0.85)
    };
  }

  private blockFromCurrent(): SessionBlock {
    this.render();
    const canvas = this.mode === '3d' ? this.canvas3d : this.canvas2d;
    return {
      name: this.notes.name || t('untitled'),
      objective: this.notes.objective,
      description: this.notes.description,
      coachingPoints: this.notes.coachingPoints,
      progression: this.notes.progression,
      imageDataUrl: canvas.toDataURL('image/jpeg', 0.85)
    };
  }

  // ------------------------------------------------------------------ modals

  private modal(title: string): { body: HTMLElement; close: () => void } {
    const overlay = this.el('div', 'modal-overlay', document.body);
    const box = this.el('div', 'modal', overlay);
    const head = this.el('div', 'modal-head', box);
    head.textContent = title;
    const closeBtn = this.el('button', 'ibtn', head);
    closeBtn.textContent = '\u00d7';
    const body = this.el('div', 'modal-body', box);
    const close = (): void => overlay.remove();
    closeBtn.onclick = close;
    overlay.onclick = (e) => {
      if (e.target === overlay) close();
    };
    return { body, close };
  }
}
