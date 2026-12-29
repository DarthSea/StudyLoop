import {readFile} from 'node:fs/promises'

// Only used by the local synthetic preview. Never clear or repopulate an old book.
export async function upgradePreview(store){
  const version=store.prepare('PRAGMA user_version').get().user_version
  if(version===2)return
  if(version!==1)throw Error('无法识别此预览库的版本，已保留原文件。')
  const tail=await readFile(new URL('../../drizzle/0008_studyloop_atlas_learning.sql',import.meta.url),'utf8')
  store.exec('BEGIN IMMEDIATE')
  try{
    if(!store.prepare("SELECT 1 FROM pragma_table_info('studyloop_atlas_access') WHERE name='learning_sync'").get())
      store.exec(tail)
    store.prepare('SELECT revision FROM studyloop_atlas_learning LIMIT 0').all()
    store.prepare('SELECT accepted_revision,reference_data FROM studyloop_atlas_versions LIMIT 0').all()
    store.exec('PRAGMA user_version=2; COMMIT')
  }catch(e){store.exec('ROLLBACK');throw e}
}
