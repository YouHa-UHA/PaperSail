// Only the Electron main process may run this installer. Paths are reconstructed
// from the known host and operation ID, never loaded from a recovery record.
import fs = require('node:fs/promises')
import path = require('node:path')
import crypto = require('node:crypto')
import type { Stats } from 'node:fs'

type Id = 'codex' | 'workbuddy'
type Config = { raw: string; exists: boolean }
type Host = { id: Id; root: string; config: string }
type GrantStore = {
  enable(id: Id, manual: boolean, operation: string): void
  committed(id: Id, operation: string): boolean
}
type Dependencies = {
  home: string; version: string; client: Host; skillPath: string; access?: GrantStore
  directory(root: string, rel: string, create?: boolean): Promise<string | null>
  stat(file: string): Promise<Stats | undefined>
  readFile(file: string, max: number): Promise<Buffer>
  fingerprint(folder: string): Promise<string>
  readConfig(): Promise<Config>
  sourceHash(): Promise<string>
  prepareConfig(): Promise<{ original: Config; next: string }>
}
type Change = { before: string | null; after: string; identity?: string }
type Step = 'prepare' | 'skill' | 'config' | 'grant'
type RecordV1 = {
  format: 1; version: string; id: Id; operation: string; step: Step; owner: number
  config: Change | null; skill: Change | null
}
type Recovery = 'none' | 'restored' | 'modified' | 'committed'
const { join, basename } = path
const digest = (value: string | Buffer) => crypto.createHash('sha256').update(value).digest('hex')
const hashConfig = (input: Config) => input.exists ? digest(input.raw) : null
class RecoveryPending extends Error {}
const invalid = '无法核对上次连接记录，请保留备份并检查本机目录。'
const changed = '应用配置或技能刚刚发生变化，请核对后重新连接。'
const options = { flag: 'wx', mode: 0o600, flush: true } as const
// A second program may create the same bytes at the same path. With a
// different file identity it is not ours to retract.
const identity = (st: Stats | undefined) => st ? String(st.dev) + '-' + st.ino : undefined
const hex = (v: unknown) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)
function validate(record: RecordV1, id: Id) {
  const validChange = (v: Change | null) => v === null ||
    (v && hex(v.after) && (v.before === null || hex(v.before)) && v.before !== v.after &&
      (record.step === 'prepare' || (typeof v.identity === 'string' && /^-?\d+-\d+$/.test(v.identity))))
  if (record?.format !== 1 || typeof record.version !== 'string' || record.id !== id || !Number.isSafeInteger(record.owner) || record.owner <= 0 ||
      typeof record.operation !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(record.operation) ||
      !['prepare','skill','config','grant'].includes(record.step) ||
      !validChange(record.skill) || !validChange(record.config)) throw Error(invalid)
}

function installer(d: Dependencies) {
  const { client, home, access, directory, stat, readFile, fingerprint } = d
  const { id, root } = client
  const base = join(home, root)
  const work = join(base, '.papersail-connection')
  const journal = join(work, 'pending.json')
  const skill = join(base, 'skills', 'papersail-editor')
  const config = join(base, client.config)
  const paths = (op: string) => {
    const stage = join(work, '.install-' + op)
    return {
      stage, newSkill: join(stage, 'papersail-editor'), newConfig: join(stage, 'settings'),
      oldSkill: join(base, 'papersail-skill-backups', 'papersail-editor-' + op),
      oldConfig: join(base, 'papersail-config-backups', client.config + '-' + op)
    }
  }
  async function checkDir(sub: string, create = false) {
    if (!await directory(home, join(root, sub), create)) throw Error(invalid)
  }
  async function checkWork() {
    await checkDir('.papersail-connection')
    const info = await stat(work)
    if (!info || info.uid !== process.getuid!() || (info.mode & 0o077)) throw Error(invalid)
  }
  async function skillHash() {
    await checkDir('skills')
    return await stat(skill) ? fingerprint(skill) : null
  }
  async function mark(record: RecordV1, step: Step) {
    await checkWork()
    const {stage} = paths(record.operation)
    await checkDir(join('.papersail-connection',basename(stage)))
    const tmp = join(stage, step + '.json')
    await fs.writeFile(tmp, JSON.stringify({...record,step}), options)
    // The first link is exclusive. A second setup cannot claim a busy host.
    if (step === 'prepare') await fs.link(tmp, journal)
    else await fs.rename(tmp, journal)
    record.step = step
  }
  async function finish(record: RecordV1) {
    await checkWork()
    const {stage} = paths(record.operation)
    await checkDir(join('.papersail-connection',basename(stage)))
    // Remove the live pointer before deleting private staging data.
    await fs.rename(journal, join(stage,'finished.json'))
    await fs.rm(stage,{recursive:true,force:true}).catch(()=>{})
  }

  async function restoreConfig(plan: Change, files: ReturnType<typeof paths>) {
    // A first-time create links the staged file without replacing any racing
    // user file. A crash directly after link() can leave the second hard link.
    await fs.unlink(files.newConfig).catch((e: NodeJS.ErrnoException) => { if (e.code !== 'ENOENT') throw e })
    const current = hashConfig(await d.readConfig())
    if (current === plan.before) return false
    if (current !== plan.after || identity(await stat(config)) !== plan.identity) return true
    if (plan.before === null) {
      await fs.unlink(config)
    } else {
      await checkDir('papersail-config-backups')
      const bytes = await readFile(files.oldConfig, 4*1024*1024)
      if (digest(bytes) !== plan.before) throw Error(invalid)
      const restore = join(files.stage,'restore-'+crypto.randomUUID())
      await fs.writeFile(restore, bytes, options)
      if (hashConfig(await d.readConfig()) !== plan.after || identity(await stat(config)) !== plan.identity) return true
      await fs.rename(restore,config)
    }
    return false
  }
  async function restoreSkill(plan: Change, files: ReturnType<typeof paths>) {
    const current = await skillHash()
    if (current === plan.before) return false
    if (current !== null && current !== plan.after) return true
    if (plan.before !== null) {
      await checkDir('papersail-skill-backups')
      if (await fingerprint(files.oldSkill) !== plan.before) throw Error(invalid)
    }
    if (current !== null) {
      if (await skillHash() !== plan.after || identity(await stat(skill)) !== plan.identity) return true
      await fs.rename(skill,join(files.stage,'retracted-'+crypto.randomUUID()))
    }
    if (plan.before !== null) {
      if (await stat(skill)) return true
      await fs.rename(files.oldSkill,skill)
    }
    return false
  }
  async function recover(): Promise<Recovery> {
    if (!await directory(home,join(root,'.papersail-connection'))) return 'none'
    await checkWork()
    const file = await stat(journal)
    if (!file) return 'none'
    if (!file.isFile() || file.uid !== process.getuid!() || (file.mode & 0o077)) throw Error(invalid)
    const record: RecordV1 = JSON.parse((await readFile(journal,4096)).toString('utf8'))
    validate(record,id)
    if (record.owner !== process.pid) {
      try { process.kill(record.owner,0); throw Error('另一个进程正在设置此连接。') }
      catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ESRCH') throw e }
    }
    const files = paths(record.operation)
    await checkDir(join('.papersail-connection',basename(files.stage)))
    // The operation ID and the new grant are written in a single atomic rename.
    // If we died between that rename and cleanup, this was already a success.
    if (record.step === 'grant' && access?.committed(id,record.operation)) {
      await finish(record)
      return 'committed'
    }
    let modified = false, incomplete = false
    if (record.config && (record.step === 'config' || record.step === 'grant')) {
      try { modified = await restoreConfig(record.config,files) }
      catch { incomplete = true }
    }
    if (record.skill && record.step !== 'prepare') {
      try { modified = await restoreSkill(record.skill,files) || modified }
      catch { incomplete = true }
    }
    if (incomplete) throw Error(invalid)
    await finish(record)
    return modified ? 'modified' : 'restored'
  }

  async function apply(manual: boolean) {
    const input = manual ? null : await d.prepareConfig()
    const bundled = await d.sourceHash()
    await checkDir('skills',true)
    const before = await skillHash()
    const record: RecordV1 = {
      format:1,version:d.version,id,operation:crypto.randomUUID(),owner:process.pid,step:'prepare',
      skill: before === bundled ? null : {before,after:bundled},
      config: input && input.original.raw !== input.next ?
        {before:hashConfig(input.original),after:digest(input.next)} : null
    }
    const files = paths(record.operation)
    const backup = record.config?.before ? files.oldConfig : record.skill?.before ? files.oldSkill : null
    const result = {path:skill,changed:!!(record.config || record.skill),backup}
    async function checkConfig(expected: string | null) {
      if (hashConfig(await d.readConfig()) !== expected) throw Error(changed)
    }
    await checkDir('.papersail-connection',true)
    await checkWork()
    await fs.mkdir(files.stage,{mode:0o700})
    try { await mark(record,'prepare') }
    catch (error) {
      await fs.rm(files.stage,{recursive:true,force:true}).catch(()=>{})
      throw error
    }
    try {
      if (input && record.config) {
        if (input.original.exists) {
          await checkDir('papersail-config-backups',true)
          await fs.writeFile(files.oldConfig,input.original.raw,options)
          if (digest(await readFile(files.oldConfig,4*1024*1024)) !== record.config.before) throw Error(invalid)
        }
        await fs.writeFile(files.newConfig,input.next,options)
        if (digest(await readFile(files.newConfig,4*1024*1024)) !== record.config.after) throw Error(invalid)
        record.config.identity = identity(await stat(files.newConfig))
      }
      if (record.skill) {
        if (before) await checkDir('papersail-skill-backups',true)
        await fs.cp(d.skillPath,files.newSkill,{recursive:true,errorOnExist:true,force:false,
          filter:p=>basename(p)!=='.DS_Store'})
        if (await fingerprint(files.newSkill) !== bundled) throw Error('技能包校验失败，原安装未更改。')
        record.skill.identity = identity(await stat(files.newSkill))
      }
      validate({...record,step:'skill'},id)
      if (input) await checkConfig(hashConfig(input.original))
      if (await skillHash() !== before) throw Error(changed)
      if (record.skill) {
        await mark(record,'skill')
        if (before) {
          await checkDir('papersail-skill-backups')
          await fs.rename(skill,files.oldSkill)
        }
        if (await stat(skill)) throw Error(changed)
        await fs.rename(files.newSkill,skill)
      }
      if (input && record.config) {
        await mark(record,'config')
        await checkConfig(record.config.before)
        if (input.original.exists) await fs.rename(files.newConfig,config)
        else {
          await fs.link(files.newConfig,config)
          await fs.unlink(files.newConfig)
        }
      }
      await mark(record,'grant')
      if (input) await checkConfig(digest(input.next))
      if (await skillHash() !== bundled) throw Error(changed)
      if (access) {
        access.enable(id,manual,record.operation)
        // A cleanup error must not report a failed connection after activation.
        await finish(record).catch(()=>{})
      } else await finish(record)
      return result
    } catch (error) {
      let outcome: Recovery
      try { outcome = await recover() }
      catch { throw new RecoveryPending('恢复未完成。请检查目录权限，再点「重试恢复」。') }
      if (outcome === 'committed') return result
      if (outcome === 'modified') throw Error('检测到其他改动，已保留改动和备份。请核对后重新连接。')
      if ((error as Error).message === changed) throw error
      throw Error('安装失败，已撤回本次更改。请检查写入权限后重新连接。')
    }
  }
  return { apply, recover }
}
module.exports = { installer, RecoveryPending }
