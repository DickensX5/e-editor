// Copies file-type icons from the devicon package (MIT) into public/
const fs=require('fs');
for(const [key,name] of Object.entries({html:'html5',css:'css3',js:'javascript',ts:'typescript',py:'python',php:'php',json:'json',md:'markdown',github:'github'})){
  try{fs.copyFileSync(`node_modules/devicon/icons/${name}/${name}-original.svg`,`public/ic-${key}.svg`)}catch{console.warn('Icon missing: '+name)}
}
