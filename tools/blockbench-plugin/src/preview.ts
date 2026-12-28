/** Turns the open model into what the server and the client need for a preview. */
import { buildPackZip, exportModel, type Issue } from '@paradisu/animation-format';
import { strFromU8 } from 'fflate';

export interface Preview {
  issues: Issue[];
  /** Missing when there are errors. */
  update?: { name: string; model: string; data: string; packHash: string };
  zip?: Uint8Array;
}

/**
 * @param fileName the model's name
 * @param source the content of its `.bbmodel`
 * @param sessionId names the pack's namespace, so a preview never replaces a released model
 * @param sha1 hex SHA-1, as Minecraft checks packs with
 */
export async function preparePreview(
  fileName: string,
  source: string,
  sessionId: string,
  sha1: (bytes: Uint8Array) => string,
  slotId?: string,
): Promise<Preview> {
  const namespace = slotId ? `paradisu_preview_${sessionId}_${slotId}` : `paradisu_preview_${sessionId}`;
  const model = await exportModel(fileName, source, { namespace });
  if (model.issues.some(issue => issue.severity === 'error')) return { issues: model.issues };
  const zip = buildPackZip(model.pack, 'Paradisu model preview');
  return {
    issues: model.issues,
    zip,
    update: {
      name: model.name,
      model: strFromU8(model.bundle.get(`${model.name}/model.bbmodel`)!),
      data: strFromU8(model.bundle.get(`${model.name}/animation.json`)!),
      packHash: sha1(zip),
    },
  };
}
