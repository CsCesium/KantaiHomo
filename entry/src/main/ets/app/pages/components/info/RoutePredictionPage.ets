import { loadLoSBranches, loadRouteConfig, loadRoutes } from '../../../../features/referenceData';
import { Formation, FormationNameJP } from '../../../../domain/models/enums/battle';
import { getCombinedFleetType, getGameServerUrl, getMapGauges, subscribeGameState } from '../../../../features/state';
import { firstFleet } from '../../../../features/routePrediction/firstFleet';
import { RouteFleet } from '../../../../features/routePrediction/fleet';
import { Encounter, Prediction, PredictedNode, PredictedEdge, RouteAtlas, RouteMap,
  SortiePath } from '../../../../features/routePrediction/model';
import { fleetNames, nodeIcon, nodeType, probabilityText, stageFor } from '../../../../features/routePrediction/display';
import { predictRoute, stageChoices } from '../../../../features/routePrediction/predict';
import { branchGuide } from '../../../../features/routePrediction/rules/guide';
import { getActiveUserKey } from '../../../../infra/storage/db';
import { kvGetString, kvSet } from '../../../../infra/storage/kv';
import { areaName } from './sortieLogModel';
import RouteChart from './RouteChart';
import AirSimulationPanel from './AirSimulationPanel';

const ACCENT = '#62E1E8';
const GOLD = '#FFD37A';
const MAIN = '#EEF6FF';
const MUTED = '#A5B9CD';
const SURFACE = '#151E2C';
const SEAS = [1, 2, 3, 4, 5, 6, 7];

// An area change and a map tap can arrive back to back. Finish these writes
// in order, including when the page is closed and immediately reopened.
let pendingMapSave: Promise<void> = Promise.resolve();

@ComponentV2
export default struct RoutePredictionPage {
  @Event onClose: () => void;
  @Local private simulation: boolean = false;
  @Local private initialPath: string[] = [];
  private pinnedStage: boolean = false;
  @Local private wide: boolean = false;
  @Local private error: string = '';
  @Local private area: number = 1;
  @Local private current: RouteMap | null = null;
  @Local private stage: number = 1;
  @Local private server: string | null = null;
  @Local private fleet: RouteFleet | null = null;
  @Local private configReady: boolean = true;
  @Local private combined: boolean = false;
  @Local private prediction: Prediction = { nodes: [], edges: [], paths: [] };
  @Local private selected: string = '';
  @Local private pending: string[] = [];
  @Local private detail: PredictedNode | null = null;
  @Local private outgoing: PredictedEdge[] = [];
  @Local private guide: string = '';
  @Local private encounters: number = 0;
  private atlas: RouteAtlas | null = null;
  private choices: Map<string, string> = new Map();
  private unsubscribe: (() => void) | null = null;
  private detailsScroll: Scroller = new Scroller();

  aboutToAppear(): void {
    this.unsubscribe = subscribeGameState((change) => {
      if (change === 'ships' || change === 'decks' || change === 'admiral' || change === 'all') {
        void this.refresh();
      } else if (change === 'mapinfo' && !this.simulation) {
        this.syncStage();
      }
    });
    void this.load();
  }

  aboutToDisappear(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  private async load(): Promise<void> {
    this.error = '';
    try {
      const loaded = await Promise.all([loadRoutes(), loadLoSBranches()]);
      const atlas = loaded[0];
      if (!this.unsubscribe) return;
      this.atlas = atlas;
      await this.refresh();
      await pendingMapSave;
      const saved = await kvGetString(this.mapPreference()).catch(() => '');
      if (!this.unsubscribe) return;
      this.openMap(this.atlas.maps.find(m => m.id === saved) ?? this.atlas.maps[0]);
    } catch (_e) {
      this.error = '航线数据读取失败';
    }
  }

  private async refresh(): Promise<void> {
    this.server = getGameServerUrl();
    this.combined = getCombinedFleetType() > 0;
    this.configReady = await loadRouteConfig();
    this.fleet = await firstFleet();
    if (this.current) this.recalculate(this.selected);
  }

  private mapPreference(): string {
    return 'routePrediction.lastMap.' + getActiveUserKey();
  }

  private pickMap(map: RouteMap): void {
    this.openMap(map);
    const key = this.mapPreference();
    pendingMapSave = pendingMapSave.then(() => kvSet(key, map.id)).catch(() => {
      console.warn('[RoutePrediction] Failed to save map selection');
    });
  }

  private openMap(map: RouteMap): void {
    this.pinnedStage = false;
    if (this.current?.id !== map.id) this.choices.clear();
    this.current = map;
    this.area = Number(map.id[0]);
    const gauge = getMapGauges().find(g => g.mapId === Number(map.id.replace('-', '')));
    this.setStage(stageFor(map, gauge));
  }

  private syncStage(): void {
    if (!this.current || this.pinnedStage) return;
    const id = Number(this.current.id.replace('-', ''));
    const stage = stageFor(this.current, getMapGauges().find(g => g.mapId === id));
    if (stage !== this.stage) this.setStage(stage);
  }

  private toggleSimulation(): void {
    this.initialPath = [];
    this.simulation = !this.simulation;
    if (!this.simulation) this.syncStage();
  }

  private setStage(stage: number): void {
    this.stage = stage;
    if (this.current) this.choices = stageChoices(this.current, stage, this.choices);
    this.recalculate('');
  }

  private select(id: string): void {
    this.selected = id;
    this.detail = this.prediction.nodes.find(n => n.id === id) ?? null;
    this.outgoing = this.prediction.edges.filter(e => e.from === id);
    this.guide = branchGuide(this.current?.id ?? '', this.stage, this.detail, this.outgoing);
    this.encounters = this.detail?.enemies.reduce((sum: number, e: Encounter) => sum + e.count, 0) ?? 0;
    if (this.wide) this.detailsScroll.scrollEdge(Edge.Top);
  }

  private recalculate(keep: string): void {
    if (!this.current) return;
    let result: Prediction;
    try {
      result = predictRoute(this.current, this.fleet, this.choices, this.stage);
    } catch (_) {
      this.error = '航线无法计算，请重新打开航线页或切换资料版本。';
      return;
    }
    this.error = '';
    this.prediction = result;
    this.pending = result.nodes.filter(n => n.type === 91 && n.probability !== 0 && !this.choices.has(n.id))
      .map(n => n.id);
    const firstFork = result.nodes.find(n => n.probability !== 0 &&
      result.edges.filter(e => e.from === n.id && e.probability !== 0).length > 1);
    const boss = result.nodes.find(n => n.type === 5 && n.probability !== 0);
    const firstBattle = result.nodes.find(n => n.enemies.length > 0);
    this.select(keep || this.pending[0] || firstFork?.id || boss?.id || firstBattle?.id || '1');
  }

  private choose(edge: PredictedEdge): void {
    this.choices.set(edge.from, edge.to);
    this.recalculate('');
  }

  @Builder private Header(): void {
    Row({ space: 8 }) {
      Text('航线预测').fontSize(17).fontWeight(FontWeight.Bold).fontColor(MAIN).layoutWeight(1)
      if (this.current) {
        Button(this.simulation ? '返回 '+this.current.id : '制空模拟').fontSize(13).height(32)
          .backgroundColor('#1C4052').fontColor(ACCENT).margin({right:6})
          .onClick(() => this.toggleSimulation())
      }
      if (this.current && !this.simulation) {
        Select(SEAS.map((id: number): SelectOption => ({ value: areaName(id) })))
          .selected(this.area - 1).value(areaName(this.area)).font({ size: 14 }).fontColor(ACCENT)
          .backgroundColor('#1C3241')
          .onSelect((index: number) => {
            const next = this.atlas?.maps.find(m => m.id.startsWith(String(index + 1) + '-'));
            if (next) this.pickMap(next);
          })
      }
      Button('×').fontSize(22).fontColor(MUTED).width(40).height(40).backgroundColor(Color.Transparent)
        .accessibilityText('关闭航线预测').onClick(() => this.onClose?.())
    }.width('100%').height(48).padding({ left: 14, right: 4 }).backgroundColor('#0F141E')
  }

  @Builder private MapPicker(): void {
    Row({ space: 5 }) {
      ForEach(this.atlas?.maps.filter(m => m.id.startsWith(String(this.area) + '-')) ?? [], (m: RouteMap) => {
        Text(m.id).fontSize(14).fontWeight(FontWeight.Medium).height(34).layoutWeight(1)
          .fontColor(this.current?.id === m.id ? '#0B2737' : MUTED)
          .backgroundColor(this.current?.id === m.id ? ACCENT : SURFACE)
          .textAlign(TextAlign.Center).borderRadius(7)
          .onClick(() => this.pickMap(m))
      }, (m: RouteMap) => m.id)
    }.width('100%')
    if (this.current && this.current.breakpoints.length > 0) {
      Row({ space: 5 }) {
        Text('开放阶段').fontSize(12).fontColor(MUTED)
        ForEach(this.current.id === '5-6' ? ['运输', '解谜', 'P2', 'P3'] :
          this.current.id === '7-5' ? ['P1', 'P2', 'P3'] : ['P1', 'P2'], (label: string, index: number) => {
          Text(label).fontSize(13).fontColor(index + 1 === this.stage ? ACCENT : MUTED)
            .backgroundColor(index + 1 === this.stage ? '#204251' : SURFACE)
            .textAlign(TextAlign.Center).borderRadius(6).height(30).layoutWeight(1)
            .onClick(() => { this.pinnedStage = true; this.setStage(index + 1); })
        }, (label: string, index: number) => label + index)
      }.width('100%')
    }
  }

  @Builder private FleetInfo(): void {
    Column({ space: 6 }) {
      Row({ space: 8 }) {
        Text('第一舰队').fontSize(14).fontColor(MAIN).fontWeight(FontWeight.Bold)
        if (this.fleet) {
          Text((this.fleet.fastest ? '最速' : this.fleet.plus ? '高速+' : this.fleet.fast ? '高速' : '低速') +
            (this.fleet.equipmentReady ? '  ·  电探 ' + this.fleet.radar + ' 艘' : '')).fontSize(12).fontColor(ACCENT)
        }
        Blank()
        Text('刷新').fontColor(ACCENT).fontSize(13).height(28).width(40).textAlign(TextAlign.End)
          .onClick(() => { void this.refresh(); })
      }.width('100%')
      if (!this.configReady) {
        Text('航线配置不可用，部分分歧及节点信息未知。可点刷新重试。')
          .fontColor(GOLD).fontSize(12).width('100%')
      }
      if (this.fleet) {
        Text(this.fleet.ships.map(s => s.name).join('  ·  ')).fontSize(13).fontColor(MAIN).lineHeight(19).width('100%')
        Text('索敌  ' + this.fleet.scores.map((score: number, i: number) => '×' + (i + 1) + ' ' + score.toFixed(2)).join('   '))
          .fontColor(MUTED).fontSize(12).lineHeight(17).width('100%')
        if (this.combined) {
          Text('当前为联合舰队，仅按第一舰队单独出击推演。').fontColor(GOLD).fontSize(12).width('100%')
        }
      } else {
        Text('等待第一舰队及装备数据。进入母港后可查看预测，当前可查各点敌舰。')
          .fontColor(MUTED).fontSize(13).lineHeight(19).width('100%')
      }
    }.width('100%').padding({ left: 12, right: 12, top: 5, bottom: 10 }).borderRadius(10).backgroundColor(SURFACE)
  }

  @Builder private MapPanel(): void {
    this.MapPicker()
    this.FleetInfo()
    RouteChart({
      map: this.current, server: this.server, selected: this.selected, prediction: this.prediction,
      onSelect: (id: string) => this.select(id),
    })
    if (this.pending.length) {
      Row({ space: 7 }) {
        Text('请选择去向').fontSize(13).fontColor(GOLD)
        ForEach(this.pending, (id: string) => {
          Text(id + ' 点').fontSize(13).height(32).padding({ left: 12, right: 12 })
            .fontColor(GOLD).backgroundColor('#3B3430').borderRadius(6).onClick(() => this.select(id))
        }, (id: string) => id)
      }.width('100%')
    }
    Text('点选节点查看详情。边上数字为从起点持续进击、经过该边的概率。')
      .fontSize(12).lineHeight(18).fontColor(MUTED).width('100%')
  }

  @Builder private Details(): void {
    Column({ space: 8 }) {
      Row({ space: 9 }) {
        Select(this.prediction.nodes.map((n: PredictedNode): SelectOption => ({ value: n.id + ' 点' })))
          .selected(this.prediction.nodes.findIndex(n => n.id === this.selected))
          .value(this.selected + ' 点').font({ size: 15, weight: FontWeight.Bold })
          .fontColor(MAIN).backgroundColor('#253649')
          .onSelect((index: number) => this.select(this.prediction.nodes[index].id))
        if (this.detail) {
          Row({ space: 5 }) {
            Image($rawfile(nodeIcon(this.detail.type, this.detail.id))).width(20).height(20).objectFit(ImageFit.Contain)
            Text(nodeType(this.detail.type)).fontSize(15).fontWeight(FontWeight.Bold).fontColor(MAIN)
          }
        }
        Blank()
        if (this.fleet && this.detail) {
          Text(this.detail.probability === 0 && this.pending.length > 0 ? '选路待定' :
            '到达 ' + probabilityText(this.detail.probability)).fontSize(13).fontColor(ACCENT)
        }
      }.width('100%')
      if (this.detail && this.detail.type === 91) {
        Row({ space: 8 }) {
          ForEach(this.outgoing, (edge: PredictedEdge) => {
            Button('去 ' + edge.to).height(34).fontSize(14).layoutWeight(1)
              .fontColor(edge.probability !== 0 ? '#142534' : GOLD)
              .backgroundColor(edge.probability !== 0 ? GOLD : '#383432')
              .onClick(() => this.choose(edge))
          }, (edge: PredictedEdge) => edge.from + edge.to + String(edge.probability))
          Text('重选').height(34).fontSize(13).fontColor(MUTED)
            .onClick(() => { this.choices.delete(this.selected); this.recalculate(this.selected); })
        }.width('100%')
      }
      if (this.detail && this.detail.reasons.length > 0) {
        Text(this.detail.reasons.join('。')).width('100%').fontColor(MUTED).fontSize(13).lineHeight(19)
      }
      if (this.detail && this.detail.type !== 91 && this.detail.probability !== 0 && this.outgoing.length > 1) {
        ForEach(this.outgoing, (edge: PredictedEdge) => {
          Row() {
            Text(edge.from + ' → ' + edge.to).layoutWeight(1).fontSize(13).fontColor(MAIN)
            Text('分歧 ' + probabilityText(edge.probability === null || !this.detail?.probability ? null :
              edge.probability / this.detail.probability))
              .fontSize(12).fontColor(MUTED).layoutWeight(1)
            Text('累计 ' + probabilityText(edge.probability)).fontColor(ACCENT).fontSize(13)
          }.width('100%')
        }, (e: PredictedEdge) => e.from + e.to + String(e.probability) + '/' + String(this.detail?.probability))
      }
      if (this.guide) {
        Column({ space: 4 }) {
          Text('带路规则 · 按顺序判定').fontColor(ACCENT).fontSize(12).width('100%')
          Text(this.guide).fontSize(11).lineHeight(17).fontColor('#C4D5E8').width('100%')
        }.width('100%').padding(9).borderRadius(8).backgroundColor('#0E1724')
      }
      Divider().color('#2D3B4D')
      Row() {
        Text('敌方编成').fontWeight(FontWeight.Medium).fontColor(MAIN).fontSize(15)
        Blank()
        if (this.encounters > 0) {
          Text(String(this.detail?.enemies.length ?? 0) + ' 种  ·  ' + this.encounters + ' 次')
            .fontColor(this.encounters < 30 ? GOLD : MUTED).fontSize(12)
        }
      }.width('100%')
      if (this.detail && this.encounters > 0) {
        Text('KCNav / TsunDB   ' + (this.detail.range ?? (this.atlas?.start + ' – ' + this.atlas?.end)) +
          '\n全司令部等级、来路及阶段合计' + (this.encounters < 30 ? '，样本较少' : ''))
          .fontSize(11).fontColor(MUTED).lineHeight(17).width('100%')
        ForEach(this.detail.enemies, (e: Encounter) => {
          Column({ space: 4 }) {
            Row() {
              Text(FormationNameJP[e.formation as Formation] ?? '阵型 ' + e.formation)
                .fontWeight(FontWeight.Medium).fontSize(13).fontColor(MAIN).layoutWeight(1)
              Text(e.count + ' 次  ·  ' + probabilityText(e.count / this.encounters)).fontSize(12).fontColor(ACCENT)
            }.width('100%')
            Text(fleetNames(e.main, this.atlas?.names ?? {})).fontSize(13).fontColor('#C4D5E8').lineHeight(20).width('100%')
            if (e.escort.length > 0) {
              Text('护卫  ' + fleetNames(e.escort, this.atlas?.names ?? {}))
                .fontSize(13).fontColor('#C4D5E8').lineHeight(20).width('100%')
            }
          }.width('100%').padding(10).borderRadius(8).backgroundColor('#0E1724')
        }, (e: Encounter, i: number) => this.current?.id + '/' + this.selected + '/' + i)
      } else {
        Text(this.detail && [4, 5, 7, 10, 11, 13, 15, -1].includes(this.detail.type) ?
          '当前统计窗口没有记录。' : '此处没有战斗。').fontColor(MUTED).fontSize(13).width('100%')
      }
    }.padding(12).width('100%').backgroundColor(SURFACE).borderRadius(12)
  }

  @Builder private Paths(): void {
    if (this.prediction.paths.length > 0) {
      Column({ space: 10 }) {
        Row() {
          Text('预计航线').fontSize(15).fontColor(MAIN).fontWeight(FontWeight.Medium)
          Blank()
          Text(String(this.prediction.paths.length) + ' 条').fontSize(12).fontColor(MUTED)
        }.width('100%')
        ForEach(this.prediction.paths, (p: SortiePath) => {
          Row({ space: 8 }) {
            Text(p.nodes.join(' → ') + (p.pending ? '  ·  待选' : '')).fontSize(13).fontColor(MAIN)
              .lineHeight(20).layoutWeight(1)
            Text(probabilityText(p.probability)).fontSize(13).fontColor(p.pending ? GOLD : ACCENT)
            if (!p.pending && !this.combined) {
              Button('制空').fontSize(12).height(30).backgroundColor('#204251').fontColor(ACCENT)
                .onClick(()=>{this.initialPath=p.nodes.slice();this.simulation=true;})
            }
          }.width('100%').onClick(() => this.select(p.nodes[p.nodes.length - 1]))
        }, (p: SortiePath) => p.nodes.join('-') + '/' + String(p.probability) + '/' + String(p.pending))
        Text('常规海域社区带路规则估算，假定持续进击。未知表示路线可能成立，概率未确定。')
          .fontColor(MUTED).fontSize(12).lineHeight(18).width('100%')
      }.padding(12).width('100%').backgroundColor(SURFACE).borderRadius(12)
    }
  }

  build() {
    Column() {
      this.Header()
      if (this.error) {
        Text(this.error).fontSize(14).fontColor('#FFAC95').padding(20)
        Button('重试').onClick(() => { void this.load(); })
      } else if (!this.current) {
        LoadingProgress().width(36).height(36).color(ACCENT).margin(24)
      } else if (this.simulation) {
        AirSimulationPanel({ map:this.current, stage:this.stage, pinned:this.pinnedStage, initial:this.initialPath,
          source:(this.atlas?.source ?? '')+' '+(this.atlas?.start ?? '')+' – '+(this.atlas?.end ?? ''),
          airFactors:this.atlas?.airFactors, turns:this.choices, names:this.atlas?.names ?? {},
          server:this.server, wide:this.wide })
          .width('100%').layoutWeight(1)
      } else if (this.wide) {
        Row({ space: 10 }) {
          Scroll() {
            Column({ space: 9 }) {
              this.MapPanel()
              this.Paths()
            }.width('100%').padding({ bottom: 20 })
          }.layoutWeight(6).align(Alignment.TopStart)
          Scroll(this.detailsScroll) {
            Column() {
              this.Details()
            }.width('100%').padding({ bottom: 20 })
          }.layoutWeight(4).align(Alignment.TopStart)
        }.width('100%').layoutWeight(1).padding({ left: 12, right: 12, top: 10 }).alignItems(VerticalAlign.Top)
      } else {
        Scroll() {
          Column({ space: 9 }) {
            this.MapPanel()
            this.Details()
            this.Paths()
          }.width('100%').padding({ left: 10, right: 10, top: 10, bottom: 20 })
        }.width('100%').layoutWeight(1).align(Alignment.TopStart)
      }
    }.width('100%').height('100%').backgroundColor('#0B111C')
    .onAreaChange((_old: Area, current: Area) => { this.wide = Number(current.width) >= 710; })
    .gesture(PanGesture({ direction: PanDirection.Right, distance: 60 }).onActionEnd(() => this.onClose?.()))
    .onClick(() => {})
  }
}
