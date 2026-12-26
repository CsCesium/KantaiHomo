import type { ApiDump } from '../../../infra/web/types';
import { matchesRequireInfo, parseRequireInfo } from '../module/require_info';
import { DumpPipeline, ParseResult, registerPipeline } from '../pipeline';

export const requireInfoPipeline: DumpPipeline = {
  name: 'require_info',
  match: matchesRequireInfo,

  parse: (dump: ApiDump): ParseResult | null => {
    const evts = parseRequireInfo(dump);
    if (!evts?.length) return null;

    return {
      preEvents: [],
      mainEvents: evts,
    };
  }
};

registerPipeline(requireInfoPipeline);
