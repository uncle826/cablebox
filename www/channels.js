/*
 * Default channel lineup for CableBox.
 *
 * You can also edit channels inside the app (Menu > Edit Channels), or host your own
 * channels.json somewhere (GitHub Gist "raw" link works) and load it with
 * Menu > Load Channels From URL.
 *
 * Channel types:
 *   videos   : a list of YouTube videos that loop on a "TV schedule" (you land mid-show when you tune in)
 *   playlist : a YouTube playlist ID (PL... or UU... for a channel's uploads)
 *   live     : a YouTube channel ID (UC...) - plays whatever that channel is streaming live right now
 *   mp4      : direct video file links (.mp4 / .webm) that loop on a schedule
 *
 * Each item in "videos" can be a YouTube link, a bare video ID, or {id, title, dur}
 * ("dur" is length in seconds; optional - the app learns real lengths as it plays).
 * "block" is the name shown in the guide when a channel plays lots of short videos.
 */
window.DEFAULT_CHANNELS = [
  {
    num: 99, call: "ANTI", name: "Anti-Piracy Channel", type: "videos", block: "Anti-Piracy Warning",
    videos: [{ id: "eBALXXGdbEE", title: "Anti-Piracy Warning", dur: 166 }]
  },
  {
    num: 101, call: "TOON", name: "Toon Network", type: "videos", block: "Cartoon Shorts",
    videos: [
      { id: "aqz-KE-bpKQ", title: "Big Buck Bunny", dur: 635 },
      { id: "TLkA0RELQ1g", title: "Elephants Dream", dur: 654 },
      { id: "WhWc3b3KhnY", title: "Spring", dur: 464 },
      { id: "Y-rmzh0PI3c", title: "Cosmos Laundromat", dur: 730 }
    ]
  },
  {
    num: 102, call: "FLIX", name: "Open Movie Channel", type: "videos", block: "Blender Movie Marathon",
    videos: [
      { id: "eRsGyueVLvQ", title: "Sintel", dur: 888 },
      { id: "R6MlUcmOul8", title: "Tears of Steel", dur: 734 }
    ]
  },
  {
    num: 110, call: "HITS", name: "2010s Hits", type: "videos", block: "Hit Music Videos",
    videos: [
      { id: "9bZkp7q19f0", title: "PSY - Gangnam Style", dur: 253 },
      { id: "OPf0YbXqDm0", title: "Mark Ronson - Uptown Funk ft. Bruno Mars", dur: 271 },
      { id: "hT_nvWreIhg", title: "OneRepublic - Counting Stars", dur: 284 },
      { id: "CevxZvSJLk8", title: "Katy Perry - Roar", dur: 270 },
      { id: "RgKAFK5djSk", title: "Wiz Khalifa - See You Again ft. Charlie Puth", dur: 238 },
      { id: "e-ORhEE9VVg", title: "Taylor Swift - Blank Space", dur: 273 },
      { id: "kffacxfA7G4", title: "Justin Bieber - Baby ft. Ludacris", dur: 225 },
      { id: "pRpeEdMmmQ0", title: "Shakira - Waka Waka", dur: 211 },
      { id: "ktvTqknDobU", title: "Imagine Dragons - Radioactive", dur: 189 },
      { id: "1G4isv_Fylg", title: "Coldplay - Paradise", dur: 261 },
      { id: "nfWlot6h_JM", title: "Taylor Swift - Shake It Off", dur: 242 },
      { id: "YQHsXMglC9A", title: "Adele - Hello", dur: 367 },
      { id: "lp-EO5I60KA", title: "Ed Sheeran - Thinking Out Loud", dur: 297 },
      { id: "hLQl3WQQoQ0", title: "Adele - Someone Like You", dur: 285 },
      { id: "60ItHLz5WEA", title: "Alan Walker - Faded", dur: 212 },
      { id: "YykjpeuMNEk", title: "Coldplay - Hymn For The Weekend", dur: 261 },
      { id: "JGwWNGJdvx8", title: "Ed Sheeran - Shape of You", dur: 263 },
      { id: "2Vv-BfVoq4g", title: "Ed Sheeran - Perfect", dur: 280 },
      { id: "kJQP7kiw5Fk", title: "Luis Fonsi - Despacito ft. Daddy Yankee", dur: 282 }
    ]
  },
  {
    num: 111, call: "CLSC", name: "Classic Videos", type: "videos", block: "Classic Music Videos",
    videos: [
      { id: "fJ9rUzIMcZQ", title: "Queen - Bohemian Rhapsody", dur: 360 },
      { id: "4fndeDfaWCg", title: "Backstreet Boys - I Want It That Way", dur: 220 },
      { id: "dQw4w9WgXcQ", title: "Rick Astley - Never Gonna Give You Up", dur: 213 }
    ]
  },
  { num: 120, call: "LOFI", name: "Lofi Radio", type: "live", channel: "UCSJ4gkVC6NrvII8umztf0Ow" },
  { num: 130, call: "NASA", name: "NASA TV", type: "live", channel: "UCLA_DiR1FfKNvjuUpBHmylQ" },
  { num: 200, call: "NBCN", name: "NBC News NOW", type: "live", channel: "UCeY0bbntWzzVIaj2z3QigXg" },
  { num: 201, call: "SKY", name: "Sky News", type: "live", channel: "UCoMdktPbSTixAyNGwb-UYkQ" },
  { num: 202, call: "AJE", name: "Al Jazeera English", type: "live", channel: "UCNye-wNBqNL5ZzHSJj3l8Bg" },
  { num: 300, call: "BLND", name: "Blender Studio", type: "playlist", list: "UUSMOQeBJ2RAnuFungnQOxLg" },
  {
    num: 999, call: "TEST", name: "Video Test (plain MP4, not YouTube)", type: "mp4",
    videos: [{ url: "https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/720/Big_Buck_Bunny_720_10s_1MB.mp4", title: "Test Pattern: Big Buck Bunny clip", dur: 10 }]
  },
  {
    num: 400, call: "FIRE", name: "Yule Log Channel", type: "videos",
    videos: [{ id: "L_LUpnjgPso", title: "Cozy Fireplace", dur: 36000 }]
  }
];
