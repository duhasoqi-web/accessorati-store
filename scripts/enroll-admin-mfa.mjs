// Run locally in a private terminal. Never paste the secret into chat or source control.
import {randomUUID} from 'node:crypto';
import readline from 'node:readline/promises';
import {stdin,stdout} from 'node:process';
import {Writable} from 'node:stream';
let muted=false;
const output=new Writable({write(chunk, encoding, done){
 if(muted) done();
 else stdout.write(chunk, encoding, done);
}});
const rl=readline.createInterface({input:stdin,output,terminal:Boolean(stdin.isTTY)});
async function hidden(prompt){
 if(!stdin.isTTY) throw Error('Use an interactive terminal to protect password input.');
 stdout.write(prompt);
 muted=true;
 try { return await rl.question(''); }
 finally { muted=false; stdout.write('\n'); }
}
try{
 const url=(process.env.SUPABASE_URL||await rl.question('Supabase project URL: ')).trim().replace(/\/$/,'');
 if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url))throw Error('Use your official https://PROJECT.supabase.co URL.');
 const key=process.env.SUPABASE_PUBLISHABLE_KEY||await rl.question('Supabase publishable / anon key (NOT service_role): ');
 const email=(await rl.question('Confirmed admin email: ')).trim();
 let password=process.argv.includes('--show-password')
  ? await rl.question('Admin password (visible): ')
  : await hidden('Admin password (hidden): ');
 async function call(path,body,token){const r=await fetch(url+'/auth/v1'+path,{method:'POST',headers:{apikey:key.trim(),'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});const d=await r.json();if(!r.ok)throw Error((path.startsWith('/token')?'Sign in':path.endsWith('/verify')?'Verify code':path.endsWith('/challenge')?'Start challenge':'Enroll authenticator')+' failed (HTTP '+r.status+(d.error_code ? ', '+d.error_code : '')+').');return d;}
 const login=await call('/token?grant_type=password',{email,password});password='';
 if(login.user.factors?.some(f=>f.status==='verified'&&f.factor_type==='totp')){
  stdout.write('MFA is already verified. Use the existing authenticator.\n');
 } else {
 const factor=await call('/factors',{factor_type:'totp',friendly_name:'BMC Man Admin '+randomUUID().slice(0,8),issuer:'BMC Man'},login.access_token);
 stdout.write('\nAdd a new time-based account in your authenticator app.\n');
 stdout.write('Email: '+email+'\nSecret (private): '+factor.totp.secret+'\n');
 const code=(await rl.question('Enter the six-digit authenticator code: ')).trim();
 if(!/^\d{6}$/.test(code))throw Error('Use a six-digit code.');
 const challenge=await call('/factors/'+factor.id+'/challenge',{},login.access_token);
 await call('/factors/'+factor.id+'/verify',{challenge_id:challenge.id,code},login.access_token);
 stdout.write('\nMFA enabled. Set Admin__UserId to this user UUID in Render: '+login.user.id+'\n');
 stdout.write('Keep your authenticator and recovery options safe. Clear the terminal containing the enrollment secret.\n');
 }
}catch(e){console.error(e.message);process.exitCode=1}finally{rl.close()}
