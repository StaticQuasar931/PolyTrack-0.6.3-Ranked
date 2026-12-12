// Shared by the browser reader and publisher; no Node dependencies.
export const SNAPSHOT_CDN_REPOSITORY = 'StaticQuasar931/PolyTrack-0.6.3-Ranked';
export const PAYLOAD_SHARDS_META = 'polytrack-snapshot-payload-shards';
const basePattern = /^https:\/\/cdn\.jsdelivr\.net\/gh\/StaticQuasar931\/PolyTrack-0\.6\.3-Ranked@([a-f0-9]{40})\/(public-snapshots[1-9]\d*)\/$/;

// The first nibble puts several large directories on one shard in 102.
// Pin its alternate routing to the generation, never to the current launcher.
export function snapshotPayloadVersion(directory) {
  return directory === 'public-snapshots102' ? 2 : 1;
}

export function snapshotPayloadShard(path, count, version=1) {
  if (![2,4].includes(count) || !(version===1 || (version===2 && count===4)) ||
      typeof path !== 'string' || path.length !== 68 || !/^[a-f0-9]{64}\.bin$/.test(path)) return null;
  return parseInt(path[version===2 ? 3 : 0],16) % count;
}

export function parseSnapshotPayloadShards(value) {
  try {
    if (typeof value === 'string') {
      if (value.length > 4096) return null;
      value = JSON.parse(value);
    }
    if (!value || typeof value.metadataBase !== 'string' ||
        !Array.isArray(value.payloadBases) || ![2,4].includes(value.payloadBases.length)) return null;
    const metadata = basePattern.exec(value.metadataBase);
    if (!metadata || metadata[0] !== value.metadataBase || value.schemaVersion !== snapshotPayloadVersion(metadata[2]) ||
        (value.schemaVersion===2 && value.payloadBases.length!==4) || Array.from(value.payloadBases).some(base => {
      const match = typeof base === 'string' ? basePattern.exec(base) : null;
      return !match || match[0] !== base || match[2] !== metadata[2];
    }) ||
        new Set([value.metadataBase,...value.payloadBases]).size !== value.payloadBases.length+1) return null;
    return Object.freeze({schemaVersion:value.schemaVersion,metadataBase:value.metadataBase,payloadBases:Object.freeze([...value.payloadBases])});
  } catch { return null; }
}

export function documentSnapshotPayloadShards() {
  try {
    if (typeof document === 'undefined') return null;
    const tags = document.querySelectorAll('meta[name="'+PAYLOAD_SHARDS_META+'"]');
    return tags.length === 1 ? parseSnapshotPayloadShards(tags[0].getAttribute('content')) : null;
  } catch { return null; }
}

export function snapshotPayloadBase(mapping, packageBase, path) {
  if (!mapping || mapping.metadataBase !== packageBase) return packageBase;
  const shard = snapshotPayloadShard(path,mapping.payloadBases.length,mapping.schemaVersion);
  return shard === null ? packageBase : mapping.payloadBases[shard];
}
