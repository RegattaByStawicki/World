import {build} from 'esbuild'
import {readFileSync,writeFileSync} from 'node:fs'
const assets={world:JSON.parse(readFileSync('public/data/world.json','utf8'))}
for(const key of ['cz','region','lake']){
 for(const file of [key+'_height.png',key==='lake'?'lake_land.jpg':key+'_ortho.jpg'])
  assets[file]='data:image/'+(file.endsWith('png')?'png':'jpeg')+';base64,'+readFileSync('public/data/'+file).toString('base64')
}
const result=await build({entryPoints:['src/hybrid/game.js'],bundle:true,minify:true,write:false,loader:{'.jpg':'dataurl','.png':'dataurl'},define:{OFFLINE_DATA:JSON.stringify(assets),'import.meta.env.BASE_URL':'"/"'},target:'es2022'})
const js=result.outputFiles[0].text.replaceAll(/<\/script/gi,'<\\/script')
const license=readFileSync('node_modules/three/LICENSE','utf8')
writeFileSync(process.argv[2]||'Regatta-H01.html',readFileSync('hybrid.html','utf8').replace(/<script type="module".*?<\/script>/,()=>'<script>/*'+license+'*/\n'+js+'</script>'))
