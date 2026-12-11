/**
 * persist — 凭证密文盒（05 篇 §9 credentials 行加密细则，2026-09-05 persist
 * 落码批补细则的落码面）。
 *
 * AES-256-GCM：
 *  - 密钥 = 数据目录 secret.key（32 字节随机，0600，缺失自动生成——首启自举）；
 *  - 密文自描述 `v1:<base64(iv|tag|ct)>`（iv 12 字节随机 / tag 16 字节 / ct 明文等长）；
 *  - 解密失败（密钥丢失/不匹配/密文损坏）→ fail-loud `PERSIST_SECRET_UNREADABLE`
 *    ——重录凭证即恢复（旧密文作废，不静默降级为明文存储）；
 *  - 空明文写入侧即拒（fail-loud）——空明文产 iv+tag+0 字节 ct 的密文可落库
 *    但读侧长度下限恒拒，构成「写入侧接受、读取侧永久拒绝」的死凭证行
 *    （外因链：OAuth 端点 200+空 access_token 经 strField 判形过闸直落库）；
 *    与人面 runAdd 空值拦截同律——往返不变式「凡 encryptSecret 产物必可被
 *    decryptSecret 解回」由写入侧保证。
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { BaseError } from '../contracts/index.js';
import { dataFilePath, repairFileMode } from './paths.js';

/** 密钥文件名（数据目录内） */
export const SECRET_KEY_BASENAME = 'secret.key';

/** 密钥长度（字节——AES-256；导出供跨文件 warn 文案单源引用） */
export const SECRET_KEY_LENGTH = 32;

/** GCM 推荐 iv 长度（12 字节） */
const IV_LENGTH = 12;

/** GCM 认证标签长度（16 字节） */
const TAG_LENGTH = 16;

/** 密文版本前缀（自描述格式——未来算法升级走 v2 前缀，v1 读侧永在） */
const BOX_PREFIX = 'v1:';

/**
 * 只读面密钥读取（2026-12-11 模型配置对抗审查清偿批——openStoreReadonly 消费位）：
 * 在场才读、缺席折 `{kind:'absent'}` **不创建、不修权限**（诊断面不得触碰被诊断物
 * ——与 loadOrCreate 的「自举创建 + 权限自检修复」语义分立：readExistingKey
 * 的 repairFileMode 在只读路径会 chmod 密钥文件）；坏长度折 `{kind:'bad-length'}`
 * 不抛——两形分立返回（终审 M1 清偿：缺席形的「开进程自举新钥」与坏长度形的
 * 「移除文件重录凭证（开进程不修复——写开将拒开）」指路相反，须可判别）。
 */
export type SecretKeyLoad =
  | { readonly kind: 'key'; readonly key: Buffer }
  | { readonly kind: 'absent' }
  | { readonly kind: 'bad-length'; readonly length: number };

export function loadSecretKey(dataDir: string): SecretKeyLoad {
  const keyPath = dataFilePath(dataDir, SECRET_KEY_BASENAME);
  if (!existsSync(keyPath)) return { kind: 'absent' };
  const key = readFileSync(keyPath);
  if (key.length !== SECRET_KEY_LENGTH) return { kind: 'bad-length', length: key.length };
  return { kind: 'key', key };
}

/**
 * 加载或生成数据密钥（幂等自举）：
 *  - 在场：读出并校验长度（长度异常 = 密钥文件损坏 → fail-loud，宁拒勿猜）；
 *  - 缺席：randomBytes(32) 以 wx（O_EXCL）独占创建落盘（0600——写入即带权限，
 *    勿先宽后收留窗口）。双进程并发首启的败者在 wx 收 EEXIST → 复读胜者钥
 *    收敛（先到者赢）——无 wx 则后写者静默覆盖胜者钥，败者持异钥返回 = 其
 *    密文永久 PERSIST_SECRET_UNREADABLE（check-then-write 竞态封堵）。
 * @param dataDir 数据目录（须已存在——ensureDataDir 前置）
 * @param warn 权限修复告警面（0600 自检修复 + warn，05 §6.6 同款纪律）
 * @returns 32 字节密钥
 */
export function loadOrCreateSecretKey(dataDir: string, warn: (message: string) => void): Buffer {
  const keyPath = dataFilePath(dataDir, SECRET_KEY_BASENAME);
  if (existsSync(keyPath)) {
    return readExistingKey(keyPath, warn);
  }
  const key = randomBytes(SECRET_KEY_LENGTH);
  try {
    // mode 0600 在创建时即生效（open(2) O_CREAT 权限位——umask 只会收紧不会放宽）
    writeFileSync(keyPath, key, { mode: 0o600, flag: 'wx' });
    return key;
  } catch (err) {
    // 败者收敛：EEXIST = check-then-write 间隙他进程已胜出——弃自钥复读胜者
    // 钥（同在场路径的校验纪律）；其余写失败（EACCES/ENOSPC 等）原样上抛
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    return readExistingKey(keyPath, warn);
  }
}

/** 在场密钥读取（胜者路径与竞态败者复读共用：读出 + 长度校验 + 权限自检） */
function readExistingKey(keyPath: string, warn: (message: string) => void): Buffer {
  const key = readFileSync(keyPath);
  if (key.length !== SECRET_KEY_LENGTH) {
    throw new BaseError(
      'PERSIST_SECRET_UNREADABLE',
      `密钥文件 ${keyPath} 长度 ${key.length} ≠ ${SECRET_KEY_LENGTH} 字节（损坏或手编）——移除该文件并重录凭证可恢复（旧密文作废）`,
    );
  }
  repairFileMode(keyPath, '密钥文件', warn);
  return key;
}

/**
 * 明文 → 自描述密文（`v1:<base64(iv|tag|ct)>`）。每次加密随机 iv——同明文
 * 两次加密密文不同（GCM nonce 复用是灾难，结构性排除）。
 *  空明文拒绝（fail-loud 写入侧拦截）：不产 28 字节空 ct 密文——该形密文
 *  decryptSecret 恒拒，落库即成死凭证行（只能 rm 重录且报错话术误导为
 *  「密钥丢失或不匹配」）。外因可达链：病态 OAuth 端点 200+空 access_token
 *  经 strField 判形过闸 → setCredential(apiKey:'')；本闸在加密原语层收口，
 *  两腿（人面/机器面）判据同源。
 * @param key 32 字节密钥（loadOrCreateSecretKey 产物）
 * @param plaintext 凭证明文（api_key 等——非空）
 */
export function encryptSecret(key: Buffer, plaintext: string): string {
  if (plaintext === '') {
    // 空值 = 缺值形（与人面 runAdd 空值拦截同律；纯 Error 形同
    // plugin-tools ISO 时间戳校验——服务面输入校验无码族归属）
    throw new Error(
      '凭证明文为空——拒绝加密保存（空明文密文读侧恒不可解，会铸成只写不读的死凭证行；请检查上游是否下发了空 token）',
    );
  }
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return BOX_PREFIX + Buffer.concat([iv, tag, ciphertext]).toString('base64');
}

/**
 * 自描述密文 → 明文。任何一步失败（前缀不认识/base64 损坏/认证标签不过）
 * 统一抛 `PERSIST_SECRET_UNREADABLE`——调用方对用户的话术是「重录凭证」。
 * @param key 32 字节密钥
 * @param boxed encryptSecret 产物（或其存储态）
 */
export function decryptSecret(key: Buffer, boxed: string): string {
  const fail = (detail: string): BaseError =>
    new BaseError('PERSIST_SECRET_UNREADABLE', `凭证密文不可解读（${detail}）——密钥丢失或不匹配；重录凭证即恢复`);
  if (!boxed.startsWith(BOX_PREFIX)) throw fail('密文缺 v1: 版本前缀');
  let packed: Buffer;
  try {
    packed = Buffer.from(boxed.slice(BOX_PREFIX.length), 'base64');
  } catch {
    throw fail('base64 损坏');
  }
  // 长度下限含 ≥1 字节 ct：写侧（encryptSecret 空明文拒）后合法密文恒满足；
  // 手工伪造/历史残留的 iv+tag+0 字节 ct 形在此拦——该形若放行即空凭证静默复活
  if (packed.length < IV_LENGTH + TAG_LENGTH + 1) throw fail('密文长度不足');
  const iv = packed.subarray(0, IV_LENGTH);
  const tag = packed.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
  const ciphertext = packed.subarray(IV_LENGTH + TAG_LENGTH);
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch (err) {
    throw fail(`认证失败：${err instanceof Error ? err.message : String(err)}`);
  }
}

/** 测试/诊断面：生成临时内存密钥（:memory: 形态的凭证面用——库亡密亡） */
export function ephemeralSecretKey(): Buffer {
  return randomBytes(SECRET_KEY_LENGTH);
}
