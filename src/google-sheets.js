const { google } = require("googleapis");
let sheetsApi;
function getSheets() {
  if (sheetsApi) return sheetsApi;
  const raw=process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if(!raw)throw new Error("Не задано GOOGLE_SERVICE_ACCOUNT_JSON у Northflank.");
  let credentials;try{credentials=JSON.parse(raw);}catch{throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON має бути коректним JSON сервісного акаунта.");}
  const auth=new google.auth.GoogleAuth({credentials,scopes:["https://www.googleapis.com/auth/spreadsheets"]});
  sheetsApi=google.sheets({version:"v4",auth});return sheetsApi;
}
function dateFromIso(v){const m=String(v||"").match(/^(\d{4})-(\d{2})-(\d{2})$/);return m?new Date(Date.UTC(+m[1],+m[2]-1,+m[3])):null;}
function fmt(d){return [String(d.getUTCDate()).padStart(2,"0"),String(d.getUTCMonth()+1).padStart(2,"0"),d.getUTCFullYear()].join(".");}
function weekBounds(iso){const d=dateFromIso(iso);if(!d)throw new Error("Invalid session date: "+iso);const start=new Date(d);start.setUTCDate(start.getUTCDate()-((start.getUTCDay()-4+7)%7));const end=new Date(start);end.setUTCDate(end.getUTCDate()+6);return{start,title:fmt(start)+"-"+fmt(end)};}
const days=["НЕДІЛЯ","ПОНЕДІЛОК","ВІВТОРОК","СЕРЕДА","ЧЕТВЕР","П’ЯТНИЦЯ","СУБОТА"];
function normalizeRows(rows){return(rows||[]).filter(r=>r.length>=5&&/^\d{4}-\d{2}-\d{2}$/.test(String(r[0]||""))).map(r=>({date:String(r[0]),movie:String(r[1]||""),hall:String(r[2]||""),startTime:String(r[3]||""),endTime:String(r[4]||"")}));}
async function ensureTab(s,id,title,index=0){const meta=await s.spreadsheets.get({spreadsheetId:id});const found=(meta.data.sheets||[]).find(x=>x.properties.title===title);if(found)return found.properties.sheetId;const r=await s.spreadsheets.batchUpdate({spreadsheetId:id,requestBody:{requests:[{addSheet:{properties:{title,index}}}]}});return r.data.replies[0].addSheet.properties.sheetId;}
async function readConfig(id){const s=getSheets();try{const r=await s.spreadsheets.values.get({spreadsheetId:id,range:"Config!B2"});const v=r.data.values?.[0]?.[0];return v?JSON.parse(v):null;}catch(e){if(e.code===400||e.code===404)return null;throw e;}}
async function saveConfig(id,config){const s=getSheets();await ensureTab(s,id,"Config",0);await s.spreadsheets.values.update({spreadsheetId:id,range:"Config!A1:B2",valueInputOption:"RAW",requestBody:{values:[["key","value"],["multiplexParserConfig",JSON.stringify(config)]]}});}
async function readSchedule(id){
  const s=getSheets();const meta=await s.spreadsheets.get({spreadsheetId:id});
  const tabs=(meta.data.sheets||[]).map(x=>x.properties.title).filter(x=>/^\\d{2}\\.\\d{2}\\.\\d{4}-\\d{2}\\.\\d{2}\\.\\d{4}$/.test(x));
  const all=[];
  for(const tab of tabs){const q="'"+tab.replace(/'/g,"''")+"'";const r=await s.spreadsheets.values.get({spreadsheetId:id,range:`${q}!A1:E`});all.push(...normalizeRows(r.data.values||[]));}
  return all.sort((a,b)=>a.date.localeCompare(b.date)||a.startTime.localeCompare(b.startTime));
}
async function writeSchedule(id,sessions,meta={}){
  if(!Array.isArray(sessions)||!sessions.length)throw new Error("Порожній розклад не можна записувати.");
  const rows=sessions.map(x=>({...x,date:String(x.date||"").slice(0,10)})).filter(x=>dateFromIso(x.date)).sort((a,b)=>a.date.localeCompare(b.date)||String(a.startTime).localeCompare(String(b.startTime)));
  if(!rows.length)throw new Error("Немає сеансів з коректними датами.");
  const s=getSheets();await ensureTab(s,id,"Config",0);
  const weeks=new Map();
  for(const x of rows){const w=weekBounds(x.date);if(!weeks.has(w.title))weeks.set(w.title,{start:w.start,rows:[]});weeks.get(w.title).rows.push(x);}
  const written=[];
  for(const [title,week] of weeks){
    await ensureTab(s,id,title,1);
    const grouped=new Map();for(const x of week.rows){if(!grouped.has(x.date))grouped.set(x.date,[]);grouped.get(x.date).push(x);}
    const values=[];
    for(let i=0;i<7;i++){
      const d=new Date(week.start);d.setUTCDate(d.getUTCDate()+i);const iso=d.toISOString().slice(0,10);
      values.push([`${days[d.getUTCDay()]}, ${fmt(d)}`,"","","",""]);
      values.push(["Дата","Фільм","Зал","Початок","Завершення"]);
      for(const x of grouped.get(iso)||[])values.push([x.date,x.movie,x.hall,x.startTime,x.endTime]);
      values.push(["","","","",""]);
    }
    const q="'"+title.replace(/'/g,"''")+"'";
    await s.spreadsheets.values.clear({spreadsheetId:id,range:`${q}!A:Z`});
    await s.spreadsheets.values.update({spreadsheetId:id,range:`${q}!A1`,valueInputOption:"RAW",requestBody:{values}});
    written.push(title);
  }
  await s.spreadsheets.values.update({spreadsheetId:id,range:"Config!A4:B8",valueInputOption:"RAW",requestBody:{values:[
    ["lastSuccessfulRun",new Date().toISOString()],["lastSessionsCount",String(rows.length)],
    ["lastCinema",meta.cinema||""],["lastTab",written[0]||""],["lastFailedPages",String(meta.failed||0)]
  ]}});
  return{tabs:written,count:rows.length};
}
module.exports={readConfig,saveConfig,readSchedule,writeSchedule,weekBounds,normalizeRows};
