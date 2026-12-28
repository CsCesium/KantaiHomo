import util from '@ohos.util';
import { RouteMap, RouteEdge } from '../../../../features/routePrediction/model';
import { getGameState, subscribeGameState } from '../../../../features/state';
import { loadAaciData } from '../../../../features/referenceData';
import { kvGetString, kvSet } from '../../../../infra/storage/kv';
import { submitAirBatch } from '../../../../infra/work/AirBatch';
import { AirWorkspace, View, FleetChoice, BaseView, RouteChoice, summary, difference } from '../../../../features/airSimulation/workspace';
import { breakdown, enemyLines, slotLines, rows, RowResult, formationName } from '../../../../features/airSimulation/presentation';
import { Catalog, Battle } from '../../../../features/airSimulation/model';
import { checkCatalog } from '../../../../features/airSimulation/catalog';
import { draftKey, restore, Draft, InventoryItem } from '../../../../features/airSimulation/inventory';
import { airPackages } from '../../../../features/airSimulation/packages';
import RouteChart from './RouteChart';

const INK = '#EEF6FF';
const AQUA = '#62E1E8';
const DIM = '#ACBED0';
const AMBER = '#FFD37A';
const PLATE = '#151E2C';
const DEEP = '#0D1724';
const METRICS = ['制空确保','空优以上','均势以上'];
const PHASES = ['', '前哨', '斩杀', '通关后'];

// Serialize writes across panel lifetimes. A rapid return to the port must not read a stale draft.
let pendingSave: Promise<void> = Promise.resolve();

@ComponentV2
export default struct AirSimulationPanel {
  @Require @Param map: RouteMap;
  @Param airFactors: Catalog | undefined = undefined;
  @Param stage: number = 1;
  @Param source: string = '';
  @Param pinned: boolean = false;
  @Param initial: string[] = [];
  @Param turns: Map<string,string> = new Map<string,string>();
  @Param names: Record<string,string> = {};
  @Param server: string | null = null;
  @Param wide: boolean = false;
  @Local private view: View | undefined = undefined;
  @Local private detailRevision: number = 0;
  @Local private message: string = '';
  @Local private packMessage: string = '';
  @Local private tab: number = 0;
  @Local private high: boolean = false;
  @Local private threshold: number = 1;
  @Local private node: string = '';
  @Local private slot: string = '';
  @Local private query: string = '';
  @Local private free: boolean = false;
  @Local private page: number = 0;
  @Local private items: InventoryItem[] = [];
  @Local private showPlanes: boolean = false;
  @Local private showEnemies: boolean = false;
  private session: AirWorkspace | undefined = undefined;
  private unsubscribe: (()=>void) | undefined = undefined;
  private generation: number = 0;
  private account: number = 0;

  aboutToAppear(): void {
    this.unsubscribe=subscribeGameState(change=>{
      if (!['ships','decks','admiral','lbas','all','mapinfo'].includes(change)) return;
      const state=getGameState().getState();
      if (this.account!==(state.admiral?.memberId ?? 0)) {
        void this.open(false);
        return;
      }
      this.session?.refresh(state);
      if (this.slot) this.search();
    });
    void this.open(true);
  }

  aboutToDisappear(): void {
    this.generation++;
    this.unsubscribe?.();
    this.unsubscribe=undefined;
    this.session?.close();
  }

  private save(draft: Draft): void {
    const key=draftKey(draft.account);
    const value=JSON.stringify(draft);
    const token=this.generation;
    pendingSave=pendingSave.then(()=>kvSet(key,value)).catch(()=>{
      if (token===this.generation) this.message='草稿保存失败，请检查本地存储';
    });
  }

  private async open(initial:boolean): Promise<void> {
    const token=++this.generation;
    this.session?.close();
    this.session=undefined;
    this.view=undefined;
    this.slot='';
    this.query='';
    this.items=[];
    this.node='';
    this.message='';
    this.account=getGameState().getState().admiral?.memberId ?? 0;
    try {
      const key=draftKey(this.account);
      let catalog = this.airFactors;
      if (!catalog) {
        const manager=this.getUIContext().getHostContext()?.resourceManager;
        if (!manager) throw Error('无法访问内置制空数据');
        const data=await manager.getRawFileContent('data/air_factors.json');
        catalog=JSON.parse(util.TextDecoder.create('utf-8').decodeToString(data)) as Catalog;
        checkCatalog(catalog);
      }
      await Promise.all([pendingSave, loadAaciData()]);
      const raw=await kvGetString(key,'');
      const store=airPackages();
      if (store && !store.current) await store.restore();
      if (token!==this.generation) return;
      const state=getGameState().getState();
      if (this.account!==state.admiral?.memberId) return;
      this.session=new AirWorkspace(state,this.map,this.stage,this.names,catalog,restore(this.account,raw),
        submitAirBatch,()=>this.renderPanel(),(draft:Draft)=>this.save(draft),store?.current);
      this.session.init(initial ? this.initial : [],initial ? this.turns : new Map<string,string>(),initial && this.pinned);
      if (store) void this.checkUpdate(false);
    } catch (e) {
      if (token===this.generation) this.message=(e as Error).message;
    }
  }

  private async checkUpdate(manual:boolean): Promise<void> {
    const store=airPackages();
    if (!store) return;
    const token=this.generation;
    await store.check(manual);
    if (token===this.generation) this.packMessage=store.message+' · 重进模拟页应用新版';
  }

  private renderPanel(): void {
    if (!this.session) return;
    this.view=this.session.view();
    this.detailRevision++;
    const ids=this.view.selected.plan?.battles.map((b:Battle)=>b.id) ?? [];
    if (!ids.includes(this.node)) this.node=ids[ids.length-1] ?? '';
  }

  private search(): void {
    this.items=this.session?.equipment(this.slot,this.query,this.free) ?? [];
    this.page=0;
  }

  private apply(uid:number): void {
    try {
      this.session?.assign(this.slot,uid);
      this.slot='';
      this.items=[];
      this.message='';
    } catch (e) { this.message=(e as Error).message; }
  }

  private toggle(key:string): void {
    const s=this.session;
    if (!s) return;
    if (key==='virtual') {
      s.virtual=!s.virtual;
      this.renderPanel();
      return;
    }
    if (key==='full') s.full=!s.full;
    if (key==='upper') s.upper=!s.upper;
    s.rebuild();
  }

  @Builder private Chip(label:string, selected:boolean, click:()=>void) {
    Button(label).fontSize(13).height(34).borderRadius(8).padding({left:10,right:10})
      .fontColor(selected ? '#092636' : INK).backgroundColor(selected ? AQUA : '#25374B')
      .onClick(click)
  }

  @Builder private Note(label:string, color:string) {
    Text(label).width('100%').fontColor(color).fontSize(13).lineHeight(19)
  }

  @Builder private Lines(lines:string[]) {
    ForEach(lines,(line:string)=>{
      Text(line).fontColor(INK).fontSize(13).lineHeight(19).width('100%')
        .padding(9).backgroundColor(DEEP).borderRadius(7)
    },(line:string,i:number)=>i+'-'+line)
  }

  @Builder private Selector(labels:string[], value:string, action:(i:number)=>void) {
    Select(labels.map((s:string):SelectOption=>({value:s}))).value(value)
      .font({size:13}).fontColor(AQUA).backgroundColor('#233547').height(34)
      .onSelect((i:number)=>action(i))
  }

  @Builder private Paths(v:View) {
    Column({space:8}) {
      if (v.packageNames.length>1) {
        this.Selector(v.packageNames,v.packageNames[this.session?.index ?? 0],(i:number)=>{
          this.session?.selectMap(i);
          this.slot='';
        })
      }
      Row({space:7}) {
        this.Selector(v.fleets.map((f:FleetChoice)=>f.title),v.fleets[this.session?.deckIndex ?? 0]?.title ?? '舰队',
          (i:number)=>{this.session?.fleet(i);this.slot='';})
        if (v.stageNames.length>1) {
          this.Selector(v.stageNames,v.stageNames[(this.session?.stage ?? 1)-1],(i:number)=>this.session?.setStage(i+1))
        }
        if (this.session?.index) {
          this.Selector(['未指定','前哨','斩杀','通关后'],this.session?.phase || '敌方阶段',(i:number)=>this.session?.setPhase(PHASES[i]))
        }
      }.width('100%')
      if (this.session?.index || v.stageNames.length>1) {
        this.Chip('跟随游戏进度',false,()=>this.session?.followGame())
      }
      RouteChart({map:v.map,prediction:v.chart,server:this.session?.index ? null : this.server,selected:this.node,
        onSelect:(id:string)=>{
          if (this.session?.manual) this.session.step(id);
          else if (v.battles.includes(id)) this.node=id;
        }})
      Row({space:7}) {
        if (this.session?.allowPrediction) {
          this.Chip('预测',!this.session?.manual,()=>this.session?.setManual(false))
        }
        this.Chip('手动',!!this.session?.manual,()=>this.session?.setManual(true))
        if (this.session?.manual) {
          this.Chip('撤销',false,()=>this.session?.setPath(v.selected.path.slice(0,-1)))
          this.Chip('清空',false,()=>this.session?.setPath([]))
        }
      }.width('100%')
      if (this.session?.manual) {
        this.Note('依次点选相邻节点，随时可在途中结束。',DIM)
        Flex({wrap:FlexWrap.Wrap}) {
          ForEach(v.next,(id:string)=>{
            this.Chip('＋ '+id,false,()=>this.session?.step(id))
          },(id:string)=>id)
        }
      } else {
        if (this.session?.hasChoices) {
          this.Chip('重选能动分歧',false,()=>this.session?.clearChoices())
        }
        ForEach(v.routes,(r:RouteChoice)=>{
          if (r.path.pending) {
            this.Note(r.title,AMBER)
            Row({space:6}) {
              ForEach(v.map.edges.filter(e=>e.from===r.path.nodes[r.path.nodes.length-1] &&
                e.id<(v.map.breakpoints[(this.session?.stage ?? 1)-1] ?? Infinity)),(edge:RouteEdge)=>{
                this.Chip('去 '+edge.to,false,()=>this.session?.choose(edge.from,edge.to))
              },(edge:RouteEdge)=>String(edge.id))
            }
          } else {
            Text(r.title).fontColor(v.selected.path.join('-')===r.path.nodes.join('-') ? AQUA : INK)
              .fontSize(14).width('100%').padding(10).backgroundColor(DEEP).borderRadius(8)
              .onClick(()=>this.session?.setPath(r.path.nodes))
          }
        },(r:RouteChoice)=>r.title+'-'+v.selected.path.join('-'))
      }
      if (v.selected.notice) { this.Note(v.selected.notice,AMBER) }
      if (v.selected.path.length) { this.Note('所选  '+v.selected.path.join(' → '),AQUA) }
      if (airPackages()) {
        this.Chip('检查数据更新',false,()=>{void this.checkUpdate(true);})
        if (this.packMessage) { this.Note(this.packMessage,DIM) }
      }
    }.padding(10).width('100%').backgroundColor(PLATE).borderRadius(12)
  }

  @Builder private Wave(v:View, b:BaseView, i:number) {
    this.Selector(v.targets.map((id:string)=>id+' · 半径 '+(this.session?.catalog.radii[v.map.id]?.[id] ?? '?')),
      (i+1)+' 波 '+(b.targets[i] || '待选'),(j:number)=>this.session?.assignment(b.id,i,v.targets[j]))
  }

  @Builder private Settings(v:View) {
    Column({space:10}) {
      this.Note('基地航空队',INK)
      if (!v.bases.length) { this.Note('本图无可用基地，或尚未同步基地数据。',DIM) }
      ForEach(v.bases,(b:BaseView)=>{
        Row({space:8}) {
          Text(b.title).fontSize(14).fontColor(INK).layoutWeight(1)
          this.Chip(b.active?'出击':'不派遣',b.active,()=>{
            if (this.session) this.session.virtual=true;
            this.session?.assignment(b.id,-1,'');
          })
        }.width('100%')
        if (b.active) {
          Row({space:6}) {
            this.Wave(v,b,0)
            this.Wave(v,b,1)
          }.width('100%')
        }
      },(b:BaseView)=>JSON.stringify(b)+v.targets.join('-'))
      if (v.bases.length) {
        this.Chip('全部集中 Boss',false,()=>{
          try {this.session?.concentrate();this.message='';} catch (e) {this.message=(e as Error).message;}
        })
        this.Note('切换出击状态只改虚拟配装。两套配装共用本次派遣目标。',DIM)
      }
      Divider().color('#364454')
      this.Note('我方阵型',INK)
      this.Selector(v.formations.map((id:number)=>formationName(id)),'批量设置',
        (i:number)=>this.session?.setFormation('',v.formations[i]))
      Flex({wrap:FlexWrap.Wrap}) {
        ForEach(v.battles,(id:string)=>{
          this.Selector(v.formations.map((n:number)=>formationName(n)),id+' '+formationName(this.session?.formation(id) ?? 1),
            (i:number)=>this.session?.setFormation(id,v.formations[i]))
        },(id:string)=>id+'-'+this.session?.formation(id))
      }
    }.width('100%').padding(10).backgroundColor(PLATE).borderRadius(12)
  }

  @Builder private Equipment(v:View) {
    Column({space:9}) {
      Row() {
        Text('虚拟配装').fontColor(INK).fontWeight(FontWeight.Bold).layoutWeight(1)
        this.Chip('恢复实际',false,()=>{
          this.session?.restoreReal();
          this.slot='';
          this.message='';
        })
      }.width('100%')
      this.Note('仅使用已持有装备。点槽位换装，换舰请回游戏编成。',DIM)
      this.Lines(v.conflicts)
      if (this.slot) {
        this.Note(v.labels[v.slots.findIndex(p=>p.key===this.slot)] ?? '请重新选择槽位',AQUA)
        TextInput({placeholder:'装备或持有者',text:this.query}).fontSize(14)
          .onChange((q:string)=>{this.query=q;this.search();})
        Row({space:6}) {
          this.Chip('未装备',this.free,()=>{this.free=!this.free;this.search();})
          this.Chip('卸下',false,()=>this.apply(0))
          this.Chip('返回',false,()=>{this.slot='';})
        }
        ForEach(this.items.slice(this.page*12,this.page*12+12),(item:InventoryItem)=>{
          Text(item.name+'\n'+(item.owner?'借用 · '+item.owner:'未装备')+'  #'+item.uid+' '+item.status)
            .fontSize(13).lineHeight(18).fontColor(item.status?AMBER:INK).backgroundColor(DEEP)
            .width('100%').padding(9).borderRadius(7).enabled(!item.status).onClick(()=>this.apply(item.uid))
        },(item:InventoryItem)=>JSON.stringify(item))
        Row({space:8}) {
          if (this.page>0) {this.Chip('上页',false,()=>{this.page--;})}
          Text(this.items.length+' 件').fontColor(DIM).fontSize(12)
          if ((this.page+1)*12<this.items.length) {this.Chip('下页',false,()=>{this.page++;})}
        }
      } else {
        if (v.changes.length) {
          this.Note('换装清单',AQUA)
          this.Lines(v.changes)
        }
        ForEach(v.labels,(label:string,i:number)=>{
          Text(label).width('100%').fontColor(INK).fontSize(13).padding(10).backgroundColor(DEEP)
            .borderRadius(7).onClick(()=>{this.slot=v.slots[i].key;this.query='';this.search();})
        },(label:string,i:number)=>v.slots[i].key+label)
      }
    }.width('100%').padding(10).backgroundColor(PLATE).borderRadius(12)
  }

  @Builder private Detail(v:View,b:Battle) {
    Column({space:8}) {
      this.Note(b.id+' 点 · '+(this.high?'最高敌制空':'历史分布')+' · '+formationName(b.formation),AQUA)
      this.Note(b.warnings.length ? '估算 · '+b.warnings.join('，') : '参数完整',b.warnings.length?AMBER:DIM)
      this.Lines(breakdown(v.selected,b.id,this.high))
      Row({space:6}) {
        this.Chip('残机与全灭率',this.showPlanes,()=>{this.showPlanes=!this.showPlanes;})
        this.Chip('敌方编成',this.showEnemies,()=>{this.showEnemies=!this.showEnemies;})
      }
      if (this.showPlanes) { this.Lines(slotLines(v.selected,b.id,this.high)) }
      if (this.showEnemies) {
        this.Note('敌舰参数 · '+(this.session?.index ? '活动包' : this.airFactors ? '航线更新' : '随包')+
          ' · '+(this.session?.catalog.source ?? ''),DIM)
        this.Lines(enemyLines(b,this.session?.enemyNames() ?? this.names))
      }
    }.width('100%').padding(10).backgroundColor(PLATE).borderRadius(12)
  }

  @Builder private Compare(v:View) {
    Column({space:9}) {
      this.Note('目标点 · '+METRICS[this.threshold]+' · 历史分布 / 最高敌制空',DIM)
      this.Note('实际  '+v.reference.path.join('→'),INK)
      this.Note(v.reference.info,DIM)
      this.Note(summary(v.reference,this.threshold),AQUA)
      Divider().color('#34475A')
      this.Note('草稿  '+v.virtual.path.join('→'),INK)
      this.Note(v.virtual.info,DIM)
      this.Note(summary(v.virtual,this.threshold),AQUA)
      if (difference(v.reference,v.virtual,this.threshold)) {
        this.Note(difference(v.reference,v.virtual,this.threshold),AQUA)
      }
      if (v.reference.path.join('-')!==v.virtual.path.join('-')) {
        this.Note('航线已变化，差异同时受配装与途经节点影响。',AMBER)
      }
      if (v.virtual.notice) {this.Note(v.virtual.notice,AMBER)}
      this.Lines(v.changes)
    }.width('100%').padding(10).backgroundColor(PLATE).borderRadius(12)
  }

  @Builder private Results(v:View) {
    Column({space:8}) {
      Row({space:5}) {
        this.Selector(METRICS,METRICS[this.threshold],(i:number)=>{this.threshold=i;})
        this.Selector(['历史分布','最高敌制空'],this.high?'最高敌制空':'历史分布',(i:number)=>{this.high=i===1;})
        Blank()
        this.Chip('精算',false,()=>this.session?.compute(true))
      }.width('100%')
      if (v.selected.results) {
        this.Note('每模式 '+v.selected.results.history.trials+' 次 · 预计铝耗 '+
          ((this.high?v.selected.results.maximum.bauxite:v.selected.results.history.bauxite)/
            v.selected.results.history.trials).toFixed(1),DIM)
        Row() {
          Text('节点').width('15%').fontColor(DIM).fontSize(12)
          Text('平均制空').width('25%').fontColor(DIM).fontSize(12)
          Text('历史分布').width('30%').fontColor(DIM).fontSize(12)
          Text('最高敌制空').width('30%').fontColor(DIM).fontSize(12)
        }.width('100%').padding({left:7,right:7})
        ForEach(rows(v.selected,this.threshold,this.high),(r:RowResult)=>{
          Column({space:3}) {
            Row() {
              Text(r.id).width('15%').fontColor(INK).fontSize(14)
              Text(r.ap).width('25%').fontColor(INK).fontSize(14)
              Text(r.history).width('30%').fontColor(AQUA).fontSize(14)
              Text(r.highest).width('30%').fontColor(AMBER).fontSize(14)
            }.width('100%')
            if (r.risk) {this.Note(r.risk,AMBER)}
          }.width('100%').padding(7).borderRadius(8).backgroundColor(this.node===r.id?'#244259':DEEP)
            .onClick(()=>{this.node=r.id;})
        },(r:RowResult)=>JSON.stringify(r)+this.node)
        this.Note('点击节点查看详情。最高敌制空按陆航出击前的已知样本选取。',DIM)
      } else if (v.selected.plan?.battles?.length) {
        this.Note('后台模拟中…',DIM)
      } else {
        this.Note('选择一条航线并指定出击基地的派遣目标。',DIM)
      }
    }.width('100%').padding(10).backgroundColor(PLATE).borderRadius(12)
    if (v.selected.results) {
      ForEach(v.selected.plan?.battles.filter((b:Battle)=>b.id===this.node) ?? [],(b:Battle)=>{
        this.Detail(v,b)
      },(b:Battle)=>b.id+'-'+v.selected.results?.history?.trials+'-'+this.high+'-'+this.session?.virtual+'-'+this.detailRevision)
    }
  }

  @Builder private Right(v:View) {
    Column({space:9}) {
      Flex({wrap:FlexWrap.Wrap}) {
        this.Chip(this.session?.virtual?'虚拟配装':'实际配装',!!this.session?.virtual,()=>this.toggle('virtual'))
        this.Chip(this.session?.full?'满载':'现存搭载',false,()=>this.toggle('full'))
        this.Chip(this.session?.upper?'熟练上界':'熟练下界',false,()=>this.toggle('upper'))
      }
      this.Note(v.selected.info,INK)
      this.Note((this.session?.index ? v.packageNames[this.session.index] : this.source)+' · 击坠与对空 CI 为模拟估计',DIM)
      Flex({wrap:FlexWrap.Wrap}) {
        this.Chip('制空',this.tab===0,()=>{this.tab=0;})
        this.Chip('换装',this.tab===1,()=>{this.tab=1;})
        this.Chip('陆航·阵型',this.tab===2,()=>{this.tab=2;})
        this.Chip('对比',this.tab===3,()=>{this.tab=3;})
      }
      if (v.selected.problem) { this.Note(v.selected.problem,AMBER) }
      if (v.selected.plan?.blocked) {this.Note(v.selected.plan.blocked,AMBER)}
      if (this.tab===1) {
        this.Equipment(v)
      } else if (this.tab===2) {
        this.Settings(v)
      } else if (this.tab===3) {
        this.Compare(v)
      } else {
        this.Results(v)
      }
    }.width('100%').padding({bottom:16})
  }

  build() {
    Column({space:6}) {
      if (this.message) {this.Note(this.message,AMBER)}
      if (this.view && this.wide) {
        Row({space:10}) {
          Scroll() {this.Paths(this.view)}.layoutWeight(1).align(Alignment.TopStart)
          Scroll() {this.Right(this.view)}.layoutWeight(1).align(Alignment.TopStart)
        }.width('100%').layoutWeight(1).alignItems(VerticalAlign.Top)
      } else if (this.view) {
        Scroll() {
          Column({space:10}) {
            this.Paths(this.view)
            this.Right(this.view)
          }.width('100%')
        }.width('100%').layoutWeight(1).align(Alignment.TopStart)
      } else if (!this.message) {
        LoadingProgress().width(32).height(32).color(AQUA)
      }
    }.width('100%').height('100%').padding({top:8,left:10,right:10})
  }
}
