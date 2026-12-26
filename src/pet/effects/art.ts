// Original vector artwork shared by the store and the pet's gift animation.
const star='M40 9 49 28 70 31 55 46 58 67 40 57 21 67 25 46 10 31 31 28Z'
const heart='M40 67 12 39C-3 16 26 4 40 23 54 4 83 16 68 39Z'
const spark='M0 -8Q1 -1 7 0Q1 1 0 8Q-1 1 -7 0Q-1 -1 0 -8'
function bubble(color:string,edge:string) {
  return '<g stroke="'+edge+'"><path fill="'+edge+'" d="M7 21H73V58H40L24 72V58H7Z"/>'+
    '<path fill="'+color+'" d="M7 15H73V52H40L24 66V52H7Z"/>'+
    '<path stroke="white" d="M14 22H39"/><path stroke-width="6" d="M24 35h1m14 0h1m14 0h1"/></g>'
}
const drawings:Record<string,string>={
  coffee:'<g transform="rotate(12 40 40)"><path fill="#a2b6c9" d="M22 11H58V18L61 24V65L57 71H23L19 65V24L22 18Z"/>'+
    '<path fill="#be5738" d="M19 23H61V64H19Z"/><path fill="#74362d" stroke="none" d="M49 25H59V62H49Z"/>'+
    '<path stroke="#ffce76" d="M21 29H59M21 58H59"/><ellipse fill="#eef3ea" cx="40" cy="11" rx="19" ry="5"/>'+
    '<path d="M36 11H44"/><ellipse fill="#fff0c0" cx="40" cy="44" rx="9" ry="12" transform="rotate(40 40 44)"/>'+
    '<path d="M46 37Q37 36 40 44T34 51"/></g>',
  parts:'<g transform="rotate(-18 40 40)"><path fill="#6297bb" d="M31 8H49L51 17 61 15 70 30 63 37 71 45 62 61 51 59 49 71H31L29 59 18 61 9 45 17 37 10 30 19 15 29 17Z"/>'+
    '<circle fill="#bdeaff" cx="40" cy="38" r="23"/><circle fill="#e89a50" cx="40" cy="38" r="15"/>'+
    '<path fill="#33415c" d="M30 38 35 29 45 29 50 38 45 47 35 47Z"/><path stroke="white" d="M23 35Q25 25 36 21"/></g>',
  cake:'<path fill="#ffc677" d="M9 37 51 20 70 34V58L28 71 9 60Z"/><path fill="#ff819b" d="M9 47 28 56 70 43V51L28 64 9 54Z"/>'+
    '<path fill="#fff2dd" d="M9 30 48 15Q66 17 70 28V37L58 41Q54 54 49 43L28 50 9 40Z"/>'+
    '<path d="M9 30 28 40 70 28M28 40V50"/><path fill="#ff5474" d="M35 20Q39 8 52 15Q60 24 43 31Q34 30 35 20Z"/>'+
    '<path stroke="#73e9ac" stroke-width="5" d="M44 14 39 8M46 14 53 8"/><path stroke="#fff" d="M40 21h1"/>',
  tools:'<path fill="#657286" d="M25 25V12H55V25H49V18H31V25Z"/><rect x="7" y="24" width="66" height="42" rx="6" fill="#db5746"/>'+
    '<path fill="#ff9260" d="M7 41V29L12 23H68L73 29V41Z"/><path fill="#c3d5df" d="M17 34H26V48H17ZM54 34H63V48H54Z"/>'+
    '<path stroke="#ffe8b3" d="M15 29H33"/><path fill="#ffda70" d="M32 49H48V59H32Z"/>',
  stars:'<path fill="#4ac8c5" d="'+star+'"/><path fill="#b4fff1" d="'+star+'" transform="translate(9 6) scale(.77)"/>'+
    '<path fill="#fff6aa" d="'+spark+'" transform="translate(64 15)"/><path fill="#fff" d="'+spark+'" transform="translate(13 56)"/>',
  hearts:'<path fill="#da397a" d="'+heart+'"/><path fill="#ff84bd" d="'+heart+'" transform="translate(6 0) scale(.8)"/>'+
    '<path stroke="#fff" stroke-width="5" d="M20 29Q20 24 26 24"/><path fill="#ffe3b9" d="'+spark+'" transform="translate(62 50)"/>',
  yellow:bubble('#ffe36c','#95501d'),blue:bubble('#a6e6ff','#34569c'),
  medal:'<path fill="#e35a57" d="M24 38 10 68 25 65 33 75 41 49 49 75 56 65 70 68 56 38Z"/>'+
    '<circle fill="#df8e31" cx="40" cy="33" r="27"/><circle fill="#ffde74" cx="40" cy="31" r="22"/>'+
    '<path fill="#784427" d="'+star+'" transform="translate(20 12) scale(.50)"/><path stroke="white" d="M22 23Q26 15 36 14"/>',
}
export function artwork(id:string) {
  return '<svg xmlns="http://www.w3.org/2000/svg" class="art" aria-hidden="true" viewBox="0 0 80 80" stroke="#25273c" stroke-width="3" stroke-linejoin="round" stroke-linecap="round">'+drawings[id]+'</svg>'
}
