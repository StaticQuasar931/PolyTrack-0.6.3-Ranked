import {MAX_OVERALL_BOARDS} from './overall-board-limits.mjs';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {isDeepStrictEqual} from 'node:util';
import {computeOverall, packPlannerResults, rankTrustedTrackEntries, sanitizeProfileCosmetics, trackWeightParts} from '../workers/ranked/src/index.js';
import {aggregateServerAchievements, OWNER_PUBLIC_ID, SPECIAL_ROLLING_HILLS_TRACK_ID, SERVER_ACHIEVEMENT_VERSION, SERVER_ACHIEVEMENT_CATALOG} from '../workers/ranked/src/server-achievements.js';
import {publicOverallBackup} from './public-snapshot-backup.mjs';
import {createOverallProjectionBundle, decodeProjectionResults} from './overall-projection-bundle.mjs';

const MODEL = {algorithmVersion: 'participation-v8-s1', schemaVersion: 6};
const ID = /^[a-f0-9]{64}$/;
const count = n => Number.isSafeInteger(n) && n >= 0;
const positive = n => count(n) && n > 0;
const canonical = v => Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object'
  ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonical(v[k])])) : v;
const digest = v => createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const pick = (v, keys) => Object.fromEntries(keys.filter(k => v[k] !== undefined).map(k => [k, v[k]]));
const IDENTITY = ['name', 'countryCode', 'carId', 'carColors', 'carStyle', 'profileCosmetics', 'identityUpdatedAt', 'badges', 'cosmeticUnlocks'];
const NUMBERS = ['pbAt', 'pbCount', 'totalPlaytimeMs', 'accountCreatedAt', 'identityUpdatedAt'];
const COMPANION_LIMIT = 2 * 1024 * 1024;
const OVERALL_LIMIT = 32 * 1024 * 1024;
const INFLATE_LIMIT = 6 * 1024 * 1024;
const BASE64_LIMIT = 1400000;
// Keep catalog order identical to the worker: achievement ledgers use bit indexes.
const OFFICIAL_IDS = new Set(["5803f9e963625804e3de3246d043dc7dde847aa32e991f7f7326b0453f1fa038","7eac4fee1111152cfba4d3737410264ca0f22c7f5a2211e79f0099589b8b48c0","148826aa16ffaa23dbc453b32cff05e025ddbce1773fc7733cc13d218926515a","93c7363dfea7fb09ca1d23b72cad5df43a30841d41c8ff25fb544c85bb03c7ae","7603aaeffa1989a649dfaa8e1804bed4481b49df233e377687d0669899566e52","c117823cf6788e3247b9ee63a0c091c07352bbe352c650a7790dc6718148c2fa","e4bcaca3a583bb0eb62a700a69d14e89c852f0c5bf740fca76e0519ebdfc9ab1","7239b17057127936907a805b0caa5d8c6f6c97eca9bdabf1a5312dce479629b7","99864b635d1891d22e17eb9267527a07a92c49c0f02893729fa2ded90e3ca0f9","a5341fe706097cff2a3812a3fc0d87399254557328351ae8e5c882700fc1a196","7d134c939df80c676a258266201beedd3b93572d5603f3ff4339ff8679803715","2fe4bd46b0075cc25fc770ce50adbb68447cf493c999635bb272d231811dd264","c20b4ee3cd517ca6cae7e43f047548757287fbd08ba81b97892a3ef520159a34","88647ea04145fbbbb19b55f1590e038fb0378acb2571110f02cb545cc46b0d57","2806030c503abb41a1a26fa9a570888be14296172bb273798ef0ad87a108a2ec","4697ea67b18c3f49b30a3d8884602115536650bc5435c88e3732e64d21a72d33","e5d084e06db4ab71196fea44efeceb23c8561266a78669c324a38f92581fe2db"]);
const COMMUNITY_IDS = new Set(["fb769ac2ea77e8f19a21a9dd3071742f2342bd49c41e4748d7e8c7903d4f0778","387aab2d3400ebf74b5a780d15c911cdc695053b94be3e7ad23f6ae313b2471c","a680fa81e6a4b9dec06b4197833f0a96334a275faf387d495c9c674ffd6b8686","439f1c61263987365996667f99d65f899ec482dfe21c64edcd9a1b1ae5b4a0a9","dc7783fef2a5fbb7a2d75b9c6fdd6a9d600b833d47c6274374ea4388c707517a","f40d385d5e97e00a166a9a05d19789d8f2bf3621a8c1c8919c8bec41ab6347ab","d57a81355f36d5ef0bd2c063d251baf6d28401c275a8b3e3a62e0ae5071a2559","225fad12335dadc12b60bfa1b31369b1026d8a084fd4670583870fb3b71f7ec0","0338f449b9948f06c03ffc2ab3ab6cf551fd08a9f2c09a16156b93ef52dd4411","27c3384de80b1bed23f1ea15316abe62c8cca33e955805f23d461803f6dee8d4","d9bc51ec180bc46558e079c7949ba10b9ade52078c4c145f217a6a8543df2377","5159a8dac6a1f397407a7b5233ad570613531f6609f7dc897490c28c9f2c7a4e","1783b7b6c30e7fddf7ffb7c8a4a8a3b65c1ef6ec317d908d6eb05e6c905a57f6","ddfe00045807e2786552d1e31e1363384c365487180f65d4eff1aa41e334a8e8","4058e3616fbd79b848e70037adde4f12b4413011050aaf1c9d875cdbe2e33d68","2ec74a179c8aba94354e3c6dee2a2920bedd7d84adf4d0a691f4a7453afdb1e8","76e1920a3ca015033a0b21156848def2c248c95d97ccf4aab2312a0302beefe0","81cede50724b1ee0c2ebcef973c37d620680766bd75771c5ae2728b8732c7a66","76269faf38e8726671c05b2b9044f7aa3e66c4313cb4fa5d0fbb23fc8524fe9e","151f12fd3ebc8942f7aaef669024a0fc149bc220f370753efe14d9371acc9c87","f9283607ecec9c89583205cf08715c8f504cc271eec51209bb6fc0cc37ddc915","64bf7efaed2a47dfb03a6b152e3aef637ac251b68a725a28352f3376ff1384d7","520c4f511821ced30b99bceafbb02e6b7531e867126b0756e68d5e157691ef2f","315c9e95c567cce4feca78f5ad6e8d08d0a22dac0d56061af567b43eea3d4fa8","a8913b96daceb5b615fe45aad2bb104e04eb7db140242934657111e1d1f55b89","66f43b2d2a17f3cee05a127040ca409795058510bd3d1ac7eee224512ec532f5","fcbba504800751b0fb404a7cd1c9591befdf688ad5451ab2bc1f3651590cc5fc","9ba44e8eafd0158e7e1f63e7d609db308c53f337b79e86bd0b630225451eef34","b3889905b6df31cbe302e58e975988385607771605bf6e8e8e8e31b3d2dc8aa1","3cd94552b12fb3a8ac45ca3a5e21a882b71b31c788989b396ab382afc69414ac","3125a5f98c3b43cf1e2604e25e8504bffd714ea5843200fa8ddf0b4c58842f16","a2137c20c03ad1848098b47f70417cc0b0bf169010c825dc6fb82f37066808a0","d03b9f7c10c95f40eed389458be51bdf2437febd5673d028da134e59e503c10b","f68a709a296a60f6e6f73a2da670f95aca424be0f2fda5d6b608ece71f339b7c","a1f41dc9e884d5d4b1b6025158d70f0934dc4d892076e6c4b32dc3f3846b882e","b430aad5e481caa4588e30f46352b876b62f1ba0cf7730a15efd026c91a8f32e","95d8f7cbe11053dbdfaeeb2f3c3d8f53f0d45fb6abeb411a74949a4cf52f427f","409f26b9faf55bd0ad748177bf85ebdcfc0ddd572190e7f464f38b4a60587b7e","c1a2c5aef1029d7bbf946f08cd087dd25bad6e019a41694a48a0024c27627dc8","9e53d03f4efe86834c49ce202b528d769d9aa7a6e17732d0fc56440463956a1b","b77ec520a40c4b38d3d7d653b747b1f8627c98709096568db22cd1bfec534ba6","9f827673c4132828009237a03e12ead73eae87504b4708a79c6cc0858212262d","9acd9aef650c4ccc41bb01f72ed44dfaa13f2e4404d2e3466f09cc1adcd9a9c0","62d9989187e4508f7866e7b30aa187ddbee2595df21ff5988d7fec3589f9048d","b36162623435dc90a54f57590d2baa9f2d67a51cb12c393531f4b6d5e5528ebf","74ae56c0f278a19f3b69f3903198c7b9de09981133205856b53bf6bdf8db4211","9f4597449906aa0c2baf9a4737406385c829533e64e9e972b25b4189f4593a54","28b658c7d10eb8b5de6f465e034e87e40f70b37e4534d8c37d1f2af06b5a36d7","470af92ed4c0a6f62028d7dea4dbc7765d1db16a3698d6a0c271be582a20a7c6","a6b990137e404c9ef2cb4399c463acbed8ebfa3bb82ab5315027118604c4ec03","35fe02bf18312713c05528f0b7b8fd15c83dac50bcdcbd373040a16e8bfcc138","18b69f54f119cfb2867abded9a1574f0799a750ef94aa744d9ec8ef6b4d565ae","5ea46b3ae268a0196dcc59dabe88926400b56e29814658bfed06a284f837cefd","ab8e1c13ddf394102be1cb04adcff8411127f1e7140a216d27a94fc19b7d0428","86335d78d1a06d3dc81d80f84b8ac2e8f6359e9a206826e2c36f7d3f4351bea4","a510bbd3341f2992a12db8a3780cb8943b6087538345d58d16602d6129742df0","8cf99166f12cbb56a9df4e022a0e9b8c78973adb929dbf1e265ebb9f99f01163","33d99aad2ad5cef45b1d3afb8735c5229cfd98ac7cc24916e0da7283f7a545ce","5c00f2c90bcf8230183484225d1a417e45b0ad310379acfafd4c8f1dc7345dd7","009fad7fcc215022c6b2dbb2b6de622f07cd88d4930b8e2b6a6b74c1f5de9e44","1ad53694ee3e96aea27afa7b64d5c29d115de88a17b69cf3fe3f5609c52b040b","2ed125037366052871fbb97da6e1bda49cfeb471f6b9c8fa799d520bdb3683e2","f79b1d863d50f9e3b4489988698065c6d775ff3ec90bf91085bad05ad5ec8316","27429a1d1bf05770851e3919af70f47c6cd7a269c67032b084fb4345f6c271ce","f5c327cf09b90e4de8c3c1f9c910dbb7988cf15485d2e4beec3cc03aef408c5c","7451c2128cb96bc28195cf0ca0f83a46c3b55d78d434232d9de085dd1cf0ab36","af6ef508e1f6e47a462a6998b950ef535d1e8a38fe67ead891bf5f2de1346f43","089f2aebcfe4f24d8dda3a8a630172d2bd13793e78c5247adfaa760743a377e1","5e40f730509204c77e9c610839ed43addddbe0f8aa007168447f7fde38583905","191737cc4d1b74949e992d99371e5c7f5fc446a716af571c6e5449b23e9f4558","39bd3fa6c3c769b298c219aee7561af35a6d856bfee14b46b0b48499e7a57ed5"]);
const LEGACY_COMMUNITY_IDS = new Set(['5aafb733c264d51b09beedc7bd7eabb5e65bdded338980fcb14ae5ce36955572']);
const ACHIEVEMENT_POLICY = {eligibleTrackIds: [...OFFICIAL_IDS, ...COMMUNITY_IDS, ...LEGACY_COMMUNITY_IDS],
  beatOwnerTrackIds: [...OFFICIAL_IDS, SPECIAL_ROLLING_HILLS_TRACK_ID], ownerPublicId: OWNER_PUBLIC_ID};
const SCORING_DIGEST = digest([MODEL, ACHIEVEMENT_POLICY, SERVER_ACHIEVEMENT_VERSION, SERVER_ACHIEVEMENT_CATALOG,
  String(aggregateServerAchievements), String(computeOverall), String(rankTrustedTrackEntries), String(trackWeightParts), String(packPlannerResults)]);

function artifactBudget(name, value) {
  // Match applyCapturedOverallProjection: Overall is paged by the packager;
  // companions are not. Include its serialized trailing newline in every bound.
  const bytes = Buffer.byteLength(JSON.stringify(value) + '\n');
  const limit = name === 'overall.json' ? OVERALL_LIMIT : COMPANION_LIMIT;
  if (bytes > limit) throw Error(`${name} exceeds ${limit / 1024 / 1024} MB artifact budget (${bytes} bytes)`);
  return bytes;
}

// The sanitizer's legacy direct-board cap is 200. Sanitize every row in bounded
// chunks without inventing pagination manifests or trimming the assembled board.
function sanitizeOverall(value) {
  if (!Array.isArray(value?.entries) || value.entries.length <= 200) return publicOverallBackup(value);
  if (value.entries.length > 10000) throw Error('Invalid baseline entries limit');
  if (value.totalEntries !== value.entries.length || value.complete !== true && value.sourceComplete !== true ||
      value.pagination && (value.pagination.version !== 1 || !ID.test(value.pagination.generation) ||
        value.pagination.complete !== true || value.pagination.pageSize !== 100 ||
        value.pagination.totalEntries !== value.entries.length || value.pagination.pageCount !== Math.ceil(value.entries.length / 100))) throw Error('Incomplete large Overall source');
  const projected = publicOverallBackup({...value, entries: value.entries.slice(0, 200)});
  for (let offset = 200; offset < value.entries.length; offset += 200) {
    projected.snapshot.entries.push(...publicOverallBackup({...value, entries: value.entries.slice(offset, offset + 200)}).snapshot.entries);
  }
  return projected;
}

async function packOfflineResults(entries, snapshot, options) {
  // Preserve the authoritative packer's exact bytes and metadata for small boards.
  if (entries.length <= 200) return packPlannerResults(entries, snapshot, options);
  const chunks = [];
  let metadata;
  for (let offset = 0; offset < entries.length; offset += 200) {
    const rows = entries.slice(offset, offset + 200);
    const packed = await packPlannerResults(rows, {...snapshot, entries: rows}, options);
    if (!packed.resultBundleComplete) throw Error('Incomplete authoritative planner chunk: ' + packed.resultBundleStatus);
    metadata ??= packed;
    chunks.push(await decodeProjectionResults(packed));
  }
  const resultTracks = [...new Set(chunks.flatMap(chunk => chunk.resultTracks))].sort();
  if (resultTracks.length > options.boardLimit) throw Error('Merged planner track limit exceeded');
  const indices = new Map(resultTracks.map((id, index) => [id, index]));
  const users = new Set();
  const merged = chunks.flatMap(chunk => chunk.entries.map(row => {
    if (users.has(row.userId)) throw Error('Duplicate merged planner user');
    users.add(row.userId);
    const samples = JSON.parse(row.resultData).map(tuple => {
      if (!Array.isArray(tuple) || tuple.length !== 7 || !count(tuple[0]) || tuple[0] >= chunk.resultTracks.length) throw Error('Invalid chunk track index');
      return [indices.get(chunk.resultTracks[tuple[0]]), ...tuple.slice(1)];
    }).sort((a, b) => a[0] - b[0]);
    return {...row, resultData: JSON.stringify(samples)};
  }));
  if (merged.length !== entries.length) throw Error('Incomplete merged planner results');
  const plain = Buffer.from(JSON.stringify({resultTracks, entries: merged}));
  if (plain.length > INFLATE_LIMIT) throw Error('Merged planner exceeds 6 MB inflate budget');
  const resultBundle = gzipSync(plain).toString('base64');
  if (resultBundle.length > BASE64_LIMIT) throw Error('Merged planner exceeds 1.4M base64 budget');
  return {...metadata, resultBundleStatus: 'complete', resultBundle};
}

function model(value) {
  if (value?.algorithmVersion !== MODEL.algorithmVersion || value.schemaVersion !== MODEL.schemaVersion) throw Error('Unsupported scoring version');
}
function publicOnly(value) {
  if (value?.localPending === true || value?.calculationExact === false || value?.estimated === true ||
      value?.overallProjection === true || value?.localEstimate === true || value?._dataSource === 'local' ||
      value?.source === 'client-local' || value?.source === 'local-estimate' ||
      value?.kind === 'scoped-snapshot-v1') throw Error('Client/local estimate is not a trusted public source');
}
function identity(row) {
  const projected = publicOverallBackup({updatedAt: 0, entries: [row], trackSummaries: []}).snapshot.entries[0];
  const result = pick(projected, IDENTITY);
  for (const key of ['name', 'countryCode', 'carId', 'carColors', 'carStyle']) {
    if (result[key] != null && typeof result[key] !== 'string') throw Error('Invalid public identity metadata');
  }
  if (result.profileCosmetics) {
    for (const value of Object.values(result.profileCosmetics)) {
      if (value !== null && !['string', 'number', 'boolean'].includes(typeof value)) throw Error('Invalid cosmetic metadata');
    }
  }
  return result;
}

// Keep an explicit cosmetic selection (not missing data) so account fallback
// cannot substitute a cached style. Only the exact v7 default has this encoding.
export function compactOverallDefaults(entries) {
  const short = {version:7, title:'auto', badge:'auto', favoriteTrackId:'', overridePodium:false};
  const full = sanitizeProfileCosmetics(short);
  if (full.version !== short.version) throw Error('Unknown default cosmetic format');
  return entries.map(row => isDeepStrictEqual(row.profileCosmetics, full)
    ? {...row, profileCosmetics:{...short}} : row);
}

const DISPLAY_FIELDS = ['name', 'countryCode', 'carStyle', 'carId', 'carColors'];
const PROFILE_COUNTERS = ['pbCount', 'totalPlaytimeMs'];
const NEWCOMER_FIELDS = new Set(['accountId', 'identityUpdatedAt', ...DISPLAY_FIELDS, ...PROFILE_COUNTERS]);

function checkedNewcomers(input, now) {
  const rows = new Map();
  if (input === undefined) return rows;
  if (!(input instanceof Map) || input.size > 10000) throw Error('Invalid newcomer identity map');
  for (const [id, value] of input) {
    if (typeof id !== 'string' || !ID.test(id) || value?.accountId !== id ||
        !positive(value.identityUpdatedAt) || value.identityUpdatedAt > now ||
        Object.keys(value).some(k => !NEWCOMER_FIELDS.has(k)) ||
        typeof value.name !== 'string' || !value.name.trim() || value.name.length > 24 ||
        DISPLAY_FIELDS.some(k => value[k] !== undefined && typeof value[k] !== 'string') ||
        value.countryCode !== undefined && !/^[a-zA-Z]{2}$/.test(value.countryCode) ||
        value.carStyle !== undefined && !/^[a-zA-Z0-9_-]{1,256}$/.test(value.carStyle) ||
        ['carId', 'carColors'].some(k => value[k] !== undefined && (!value[k] || value[k].length > 64)) ||
        PROFILE_COUNTERS.some(k => value[k] !== undefined && !count(value[k])))
      throw Error('Invalid newcomer identity record');
    rows.set(id, pick(value, ['identityUpdatedAt', ...DISPLAY_FIELDS, ...PROFILE_COUNTERS]));
  }
  return rows;
}

/** Caller supplies already trusted PUBLIC captures, not verification claims from a client.
 * This function performs no I/O and does not establish backend publication or verification.
 * now is a positive millisecond timestamp (or a function returning one).
 * Optional newcomerIdentities is an account-keyed Map of saved public profile fields.
 */
export async function buildOfflineOverall({tracks, previousOverall, previousCalculation = null, previousFiles = null,
  expectedTrackIds, now, compactDefaultCosmetics = false, newcomerIdentities} = {}) {
  if (typeof compactDefaultCosmetics !== 'boolean') throw Error('Invalid Overall cosmetic encoding');
  now = typeof now === 'function' ? now() : now;
  if (!positive(now)) throw Error('Invalid calculation time');
  const newcomers = checkedNewcomers(newcomerIdentities, now);
  model(previousOverall); publicOnly(previousOverall);
  const sanitizedPrior = sanitizeOverall(previousOverall).snapshot.entries;
  if (!positive(previousOverall.sourceRevision) || !positive(previousOverall.updatedAt) ||
      previousOverall.builtRevision !== previousOverall.sourceRevision) throw Error('Invalid baseline source binding');
  if (!Array.isArray(expectedTrackIds) || !expectedTrackIds.length || expectedTrackIds.length > MAX_OVERALL_BOARDS ||
      expectedTrackIds.some(id => !ID.test(id)) || new Set(expectedTrackIds).size !== expectedTrackIds.length) throw Error('Invalid expected track catalog');
  const expected = new Set(expectedTrackIds);
  for (const row of previousOverall.trackCatalog || []) if (!expected.has(row.trackId)) throw Error('Missing expected known track');
  if (!Array.isArray(tracks) || tracks.length !== expected.size || tracks.length > MAX_OVERALL_BOARDS) throw Error('Missing or incomplete track boards');
  if (!Array.isArray(previousOverall.entries) || previousOverall.entries.length > 10000) throw Error('Invalid baseline entries limit');
  const priorIds = new Set();
  const prior = previousOverall.entries.map((row, index) => {
    publicOnly(row);
    if (typeof row?.userId !== 'string' || !ID.test(row.userId) || priorIds.has(row.userId) ||
        row.accountId !== undefined && row.accountId !== row.userId ||
        !count(row.rank) || !Number.isFinite(row.score) || row.score < 0 ||
        ['movementAt', 'rankSince', 'latestPbAt', 'identityUpdatedAt', ...PROFILE_COUNTERS]
          .some(k => row[k] !== undefined && !count(row[k]))) throw Error('Invalid baseline row metadata');
    priorIds.add(row.userId);
    return {...pick(row, ['userId', 'rank', 'score', 'movementAt', 'rankSince', 'latestPbAt']), ...identity(row),
      ...pick(sanitizedPrior[index], ['serverAchievements', 'casualRp', 'casualCompletionCount', ...PROFILE_COUNTERS])};
  }).sort((a, b) => a.userId.localeCompare(b.userId));
  const seen = new Set(); let totalRows = 0;
  const sourceBoards = tracks.map(board => {
    model(board); publicOnly(board);
    if (!ID.test(board.trackId) || !expected.has(board.trackId) || seen.has(board.trackId)) throw Error('Duplicate or unexpected track board');
    seen.add(board.trackId);
    if (!positive(board.sourceRevision) || !count(board.updatedAt) ||
        board.revision !== undefined && board.revision !== board.sourceRevision ||
        board.builtRevision !== undefined && board.builtRevision !== board.sourceRevision) throw Error('Invalid track source binding');
    const entryCount = Array.isArray(board.entries) ? board.entries.length : null;
    const reasons = [];
    if (board.complete !== true && board.sourceComplete !== true) reasons.push('missing-completeness');
    if (board.complete === false) reasons.push('complete-false');
    if (board.sourceComplete === false) reasons.push('source-complete-false');
    if (board.totalEntriesExact === false) reasons.push('total-entries-inexact');
    if (board.ranksExact === false) reasons.push('ranks-inexact');
    if (entryCount === null) reasons.push('invalid-entries');
    if (board.totalEntries !== entryCount) reasons.push('total-entries-mismatch');
    if (entryCount > 10000) reasons.push('track-row-limit');
    if (entryCount !== null && totalRows + entryCount > 100000) reasons.push('aggregate-row-limit');
    if (board.pagination && board.pagination.complete !== true) reasons.push('pagination-incomplete');
    if (board.pagination && board.pagination.totalEntries !== entryCount) reasons.push('pagination-total-mismatch');
    if (reasons.length) {
      const diagnostic = {trackId: board.trackId, reasons, entryCount, totalRowsBefore: totalRows,
        totalRowsIncludingTrack: entryCount === null ? null : totalRows + entryCount,
        ...pick(board, ['sourceRevision', 'updatedAt', 'complete', 'sourceComplete', 'totalEntries', 'totalEntriesExact', 'ranksExact']),
        pagination: board.pagination ? pick(board.pagination, ['complete', 'totalEntries', 'pageCount', 'pageSize', 'generation']) : null};
      const error = Error('Incomplete track board or absurd row limit: ' + JSON.stringify(diagnostic));
      error.code = 'OFFLINE_TRACK_BOARD_INVALID';
      error.diagnostic = diagnostic;
      throw error;
    }
    totalRows += entryCount;
    const accounts = new Set();
    const entries = board.entries.map(row => {
      publicOnly(row);
      const accountId = row?.accountId === undefined ? row?.userId : row.accountId;
      if (typeof accountId !== 'string' || !ID.test(accountId) || accounts.has(accountId) ||
          row.userId !== undefined && row.userId !== accountId || row.trackId && row.trackId !== board.trackId ||
          !positive(row.timeMs) || row.timeMs > 36000000 || typeof row.runVerified !== 'boolean' || typeof row.integrityVerified !== 'boolean' ||
          !Number.isFinite(row.weight) || row.weight < 0 || row.weight > 100 ||
          NUMBERS.some(k => row[k] !== undefined && !count(row[k])) ||
          ['rank', 'position', 'fieldSize'].some(k => row[k] !== undefined && (!positive(row[k]) || row[k] > board.entries.length)) ||
          row.competition !== undefined && (!Number.isFinite(row.competition) || row.competition <= 0 || row.competition > 100)) throw Error('Invalid track row metadata');
      accounts.add(accountId);
      const held = row.unranked === true || row.verified === false || row.verifiedState === 0 ||
        ['held', 'changed', 'pending', 'rejected', 'unverified'].some(s => [row.verificationStatus, row.validationState].includes(s));
      return {accountId, trackId: board.trackId, timeMs: row.timeMs, weight: row.weight,
        ...pick(row, ['rank', 'position', 'fieldSize', 'competition', 'timingVersion', 'verified', 'verifiedState', 'unranked', 'verificationStatus', 'validationState']),
        runVerified: row.runVerified && !held, integrityVerified: row.integrityVerified,
        ...Object.fromEntries(NUMBERS.map(k => [k, row[k] ?? 0])), ...identity({...row, userId: accountId})};
    }).sort((a, b) => a.timeMs - b.timeMs || a.accountId.localeCompare(b.accountId));
    const ranked = rankTrustedTrackEntries(entries, board.trackId);
    for (let i = 0; i < entries.length; i++) {
      for (const key of ['rank', 'position', 'fieldSize', 'weight', 'competition', 'timingVersion']) {
        if (entries[i][key] !== undefined && entries[i][key] !== ranked[i][key]) throw Error('Invalid track rank/weight metadata');
      }
    }
    return {...MODEL, trackId: board.trackId, sourceRevision: board.sourceRevision, updatedAt: board.updatedAt,
      ...pick(board, ['revision', 'signature']),
      complete: true, sourceComplete: true, totalEntries: entries.length, entries};
  }).sort((a, b) => a.trackId.localeCompare(b.trackId));
  const source = {scoringDigest: SCORING_DIGEST, sourceBoards, expectedTrackIds: [...expected].sort()};
  // Bind the opt-in display inputs to both reuse paths without changing legacy receipts.
  if (newcomers.size) source.newcomerIdentities = Object.fromEntries(newcomers);
  const inputDigest = digest({...source, prior});
  const sourceDigest = digest(source);
  const artifactNames = ['overall.json', 'overall-results.json', 'projection-source.json'];
  if (previousCalculation !== null) model(previousCalculation);
  if (previousCalculation !== null && (previousCalculation.version !== 1 || previousCalculation.source !== 'snapshot-computed-overall' ||
      !ID.test(previousCalculation.inputDigest) || !ID.test(previousCalculation.scoringDigest) ||
      !positive(previousCalculation.revision) || !positive(previousCalculation.updatedAt) || !positive(previousCalculation.backendRevision))) throw Error('Invalid previous calculation receipt');
  if (previousCalculation && (previousCalculation.sourceDigest !== undefined || previousCalculation.artifactHashes !== undefined) &&
      (!ID.test(previousCalculation.sourceDigest || '') || !previousCalculation.artifactHashes ||
       Object.keys(previousCalculation.artifactHashes).length !== artifactNames.length ||
       artifactNames.some(name => !ID.test(previousCalculation.artifactHashes[name] || '')))) throw Error('Invalid previous calculation artifact bindings');
  // A derived revision is not a new backend revision. Exact output bindings also
  // let unchanged rebuilds retain their movement history and publication times.
  const ownComputedOverall = previousCalculation?.artifactHashes?.['overall.json'] === digest(previousOverall) &&
    previousCalculation.revision === previousOverall.sourceRevision && previousCalculation.sourceRevision === previousOverall.sourceRevision &&
    previousCalculation.updatedAt === previousOverall.updatedAt;
  const backendRevision = ownComputedOverall ? previousCalculation.backendRevision : previousOverall.sourceRevision;
  const finish = (files, calculation, unchanged, artifactBytes) => ({files, calculation,
    report: {source: 'snapshot-computed-overall', firestorePublished: false, backendRevision: calculation.backendRevision,
      revision: calculation.revision, updatedAt: calculation.updatedAt, unchanged, complete: true, catalogComplete: true,
      ranksExact: true, totalEntries: files.get('overall.json').entries.length, boardCount: sourceBoards.length,
      sourceRows: totalRows, trustedRows: sourceBoards.reduce((n,b) => n + b.entries.filter(row => row.runVerified && row.integrityVerified).length, 0),
      artifactBytes,
      projectionReady: true, networkRequests: 0, writes: 0}});
  if (ownComputedOverall && previousCalculation.sourceDigest === sourceDigest && previousCalculation.scoringDigest === SCORING_DIGEST &&
      previousFiles instanceof Map && previousFiles.size === artifactNames.length &&
      artifactNames.every(name => previousFiles.has(name) && digest(previousFiles.get(name)) === previousCalculation.artifactHashes[name])) {
    const artifactBytes = Object.fromEntries([...previousFiles].map(([name,value]) => [name,artifactBudget(name,value)]));
    const boards = sourceBoards.map(board => {
      const entries = rankTrustedTrackEntries(board.entries.filter(row => row.runVerified && row.integrityVerified),board.trackId);
      return {...board,totalEntries:entries.length,totalEntriesExact:true,entries};
    });
    const bundle = await createOverallProjectionBundle({overall:previousOverall,results:previousFiles.get('overall-results.json'),tracks:boards});
    if (digest(bundle) !== previousCalculation.artifactHashes['projection-source.json']) throw Error('Retained calculation source binding mismatch');
    return finish(structuredClone(previousFiles),structuredClone(previousCalculation),true,artifactBytes);
  }
  const unchanged = previousCalculation?.inputDigest === inputDigest && previousCalculation.scoringDigest === SCORING_DIGEST &&
    previousCalculation.backendRevision === backendRevision && !ownComputedOverall;
  const revision = unchanged ? previousCalculation.revision : Math.max(previousOverall.sourceRevision, (previousCalculation?.revision ?? 0) + 1);
  const updatedAt = unchanged ? previousCalculation.updatedAt : now;
  if (!positive(revision) || revision < previousOverall.sourceRevision) throw Error('Invalid or exhausted calculation revision');
  const boards = sourceBoards.map(board => {
    const entries = rankTrustedTrackEntries(board.entries.filter(row => row.runVerified && row.integrityVerified), board.trackId);
    return {...board, totalEntries: entries.length, totalEntriesExact: true, entries};
  });
  const computed = computeOverall(boards, prior, new Set(), {includePlannerResults: true});
  const entries = aggregateServerAchievements(computed, boards, new Map(prior.map(row => [row.userId, row])),
    {...ACHIEVEMENT_POLICY, now: updatedAt}).entries;
  if (!entries.length) throw Error('Empty Overall cannot pass projection baseline validation');
  if (entries.length > 10000) throw Error('Overall exceeds 10000 users');
  const previous = new Map(prior.map(row => [row.userId, row]));
  for (const row of entries) {
    const before = previous.get(row.userId);
    row.movementAt = row.movement ? updatedAt : before?.movementAt ?? 0;
    row.rankSince = before?.rank === row.rank ? before.rankSince || updatedAt : updatedAt;
    let floor = before;
    if (before) Object.assign(row, pick(before, IDENTITY.filter(key => key !== 'cosmeticUnlocks')));
    else {
      const saved = newcomers.get(row.userId);
      if (saved && saved.identityUpdatedAt > Math.max(row.latestPbAt ?? 0, row.identityUpdatedAt ?? 0)) {
        Object.assign(row, pick(saved, ['identityUpdatedAt', ...DISPLAY_FIELDS]));
        floor = saved;
      }
    }
    // Account totals are cumulative display metadata, not a source of finishes or awards.
    for (const field of PROFILE_COUNTERS) {
      if (floor?.[field] !== undefined) row[field] = Math.max(row[field] ?? 0, floor[field]);
    }
  }
  const metadata = {...MODEL, sourceRevision: revision, builtRevision: revision, revision, updatedAt, builtAt: updatedAt};
  const raw = {...metadata, serverAchievementVersion: SERVER_ACHIEVEMENT_VERSION, entries, trackSummaries: [], trackCatalog: boards.map(b => ({trackId: b.trackId, updatedAt: b.updatedAt})),
    complete: true, sourceComplete: true, totalEntriesExact: true, totalEntries: entries.length, publishedEntries: entries.length,
    entryLimit: entries.length <= 200 ? 200 : 10000, trackLimit: MAX_OVERALL_BOARDS, averagePlacementVersion: 2};
  const packed = await packOfflineResults(entries, raw, {boardCount: boards.length, boardLimit: MAX_OVERALL_BOARDS, boardLimitReached: false});
  if (!packed.resultBundleComplete) throw Error('Incomplete authoritative planner bundle: ' + packed.resultBundleStatus);
  const {snapshot: overall, planner} = sanitizeOverall({...raw, ...packed});
  if (compactDefaultCosmetics) overall.entries = compactOverallDefaults(overall.entries);
  Object.assign(overall, {ranksExact: true, catalogComplete: true, trackCatalogComplete: true});
  if (!planner.available) throw Error('Public planner sanitizer rejected results');
  const results = {...planner.document, schemaVersion: MODEL.schemaVersion};
  if (results.resultBundle.length > BASE64_LIMIT) throw Error('Planner exceeds 1.4M base64 budget');
  await decodeProjectionResults(results);
  const artifactBytes = {'overall.json': artifactBudget('overall.json', overall),
    'overall-results.json': artifactBudget('overall-results.json', results)};
  const bundle = await createOverallProjectionBundle({overall, results, tracks: boards});
  artifactBytes['projection-source.json'] = artifactBudget('projection-source.json', bundle);
  const files = new Map([['overall.json',overall],['overall-results.json',results],['projection-source.json',bundle]]);
  const calculation = {version: 1, source: 'snapshot-computed-overall', ...MODEL, scoringDigest: SCORING_DIGEST,
    inputDigest, sourceFingerprint: inputDigest, sourceDigest, revision, sourceRevision: revision, updatedAt, backendRevision,
    artifactHashes: Object.fromEntries([...files].map(([name,value]) => [name,digest(value)]))};
  return finish(files,calculation,unchanged,artifactBytes);
}
