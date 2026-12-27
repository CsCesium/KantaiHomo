import { AnyRankingEvt, RankingSnapshotEvent } from '../../../domain/events/ranking';
import { RankingSnapshot } from '../../state/type';
import { getAdmiral, updateRanking } from '../../state';
import { registerHandler } from '../persist/registry';
import { Handler, HandlerEvent, PersistDeps } from '../persist/type';
import { saveRankingToKV } from '../../state/senkaInit';

class RankingPersistHandler implements Handler {
  async handle(ev: HandlerEvent, deps: PersistDeps): Promise<void> {
    const e = ev as AnyRankingEvt;
    if (e.type === 'RANKING_SNAPSHOT') {
      await this.handleSnapshot(e as RankingSnapshotEvent);
    }
  }

  private async handleSnapshot(ev: RankingSnapshotEvent): Promise<void> {
    const admiral = getAdmiral();
    if (!admiral) return;

    const myId = String(admiral.memberId);
    const myNick = admiral.nickname;

    const byId = ev.payload.entries.find(e => e.memberId === myId);
    const byName = ev.payload.entries.filter(e => !e.memberId && e.nickname === myNick);
    const myEntry = byId ?? (byName.length === 1 ? byName[0] : undefined);
    if (!myEntry) return;

    const snapshot: RankingSnapshot = {
      rank: myEntry.rank,
      senka: myEntry.senka,
      exp: admiral.experience,
      memberId: myId,
      capturedAt: ev.timestamp,
    };

    const normalized = updateRanking(snapshot);
    await saveRankingToKV(normalized);
  }
}

const handler = new RankingPersistHandler();
registerHandler('RANKING_SNAPSHOT', handler);
