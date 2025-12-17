import { useMemo } from 'react'

function hash32(input: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

function mulberry32(seed: number) {
  let t = seed >>> 0
  return () => {
    t += 0x6d2b79f5
    let x = Math.imul(t ^ (t >>> 15), 1 | t)
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x)
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}

type WindowSpec = {
  left: number
  top: number
  on: boolean
  flicker: boolean
  color: string
  opacity: number
}

function Building({
  width,
  height,
  left,
}: {
  width: number
  height: number
  left: number
}) {
  const windows = useMemo<WindowSpec[]>(() => {
    const cols = Math.max(1, Math.floor(width / 8))
    const rows = Math.max(1, Math.floor(height / 10))
    const rand = mulberry32(hash32(`building:${width}:${height}:${left}`))

    const wins: WindowSpec[] = []
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (rand() > 0.4) {
          const on = rand() > 0.3
          const flicker = rand() > 0.9
          const color = rand() > 0.9 ? '#ffeb3b' : '#aeea00'
          const opacity = rand() * 0.5 + 0.2
          wins.push({
            left: c * 8 + 2,
            top: r * 10 + 4,
            on,
            flicker,
            color,
            opacity,
          })
        }
      }
    }
    return wins
  }, [width, height, left])

  return (
    <div 
      className="absolute bottom-0 bg-slate-900 border-t border-r border-l border-white/5 shadow-2xl"
      style={{ 
        width: `${width}%`, 
        height: `${height}%`, 
        left: `${left}%`,
        zIndex: Math.floor(height) 
      }}
    >
      {/* 3D Effect Top Highlight */}
      <div className="absolute top-0 left-0 w-full h-[1px] bg-white/20" />
      
      {/* Windows */}
      <div className="w-full h-full relative overflow-hidden opacity-80">
        {windows.map((w, i) => (
          w.on && (
            <div 
              key={i}
              className={`absolute w-1 h-1.5 rounded-[1px] ${w.flicker ? 'animate-pulse' : ''}`}
              style={{
                left: `${w.left}%`,
                top: `${w.top}%`,
                background: w.color,
                opacity: w.opacity,
                boxShadow: '0 0 2px rgba(255, 255, 255, 0.2)'
              }}
            />
          )
        ))}
      </div>
    </div>
  )
}

function CityLayer({ count, minHeight, maxHeight, opacity }: { count: number, minHeight: number, maxHeight: number, opacity: number }) {
  const buildings = useMemo(() => {
    const rand = mulberry32(hash32(`layer:${count}:${minHeight}:${maxHeight}:${opacity}`))
    const b: Array<{ width: number; height: number; left: number }> = []
    let currentLeft = -5
    while (currentLeft < 105) {
      const width = rand() * 5 + 3 // 3-8% width
      b.push({
        width,
        height: rand() * (maxHeight - minHeight) + minHeight,
        left: currentLeft
      })
      currentLeft += width - 0.5 // Overlap slightly
    }
    return b
  }, [count, minHeight, maxHeight, opacity])

  return (
    <div className="absolute bottom-0 left-0 w-full h-full pointer-events-none" style={{ opacity }}>
      {buildings.map((b, i) => (
        <Building key={i} {...b} />
      ))}
    </div>
  )
}

export function Background() {
  return (
    <div className="fixed inset-0 pointer-events-none overflow-hidden z-0 bg-black">
       {/* Realistic Night Sky Gradient */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_#1a1d29_0%,_#000000_100%)]" />
      
      {/* Grain/Noise Texture Overlay */}
      <div className="absolute inset-0 opacity-[0.03] pointer-events-none" 
           style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noiseFilter'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.65' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noiseFilter)'/%3E%3C/svg%3E")` }} 
      />

      {/* Stars */}
      <div className="snow-container opacity-60">
        <div className="snow-layer snow-1" />
        <div className="snow-layer snow-2" />
      </div>

      {/* Moon/Glow */}
      <div className="absolute top-10 right-10 w-32 h-32 rounded-full bg-white blur-[80px] opacity-10" />

      {/* Flying Santa & Reindeer - Better Silhouette */}
      <div className="santa-wrapper absolute top-[15%] -left-[20%] w-full animate-fly-santa z-20">
         <div className="relative w-64 h-24 opacity-90 drop-shadow-[0_0_15px_rgba(255,255,255,0.3)]">
            <svg viewBox="0 0 280 60" className="w-full h-full fill-white">
                {/* Reindeer 1 */}
                <path d="M40,30 Q45,25 50,30 T60,30 L60,40 L55,45 L45,45 L40,40 Z M50,25 L55,15 M52,25 L48,15" transform="translate(180, 0) scale(0.8)" />
                {/* Reindeer 2 */}
                <path d="M40,30 Q45,25 50,30 T60,30 L60,40 L55,45 L45,45 L40,40 Z M50,25 L55,15 M52,25 L48,15" transform="translate(140, 5) scale(0.8)" />
                {/* Reindeer 3 */}
                <path d="M40,30 Q45,25 50,30 T60,30 L60,40 L55,45 L45,45 L40,40 Z M50,25 L55,15 M52,25 L48,15" transform="translate(100, 2) scale(0.8)" />
                {/* Sleigh & Santa */}
                <path d="M10,35 C10,35 20,50 40,45 C40,45 35,30 35,30 L15,30 Z M25,30 L25,20 C25,20 30,15 35,20 L35,30" transform="translate(0, 0) scale(1.2)" />
                {/* Connection Lines */}
                <line x1="40" y1="40" x2="100" y2="35" stroke="white" strokeWidth="0.5" opacity="0.3" />
                <line x1="100" y1="35" x2="140" y2="38" stroke="white" strokeWidth="0.5" opacity="0.3" />
                <line x1="140" y1="38" x2="180" y2="33" stroke="white" strokeWidth="0.5" opacity="0.3" />
            </svg>
         </div>
      </div>

      {/* Far City Layer - Darker, less detail */}
      <div className="absolute bottom-0 left-0 w-full h-64 opacity-40 blur-[1px]">
         <CityLayer count={15} minHeight={10} maxHeight={25} opacity={1} />
      </div>

      {/* Middle City Layer */}
      <div className="absolute bottom-0 left-0 w-full h-48 opacity-70">
         <CityLayer count={10} minHeight={15} maxHeight={35} opacity={1} />
      </div>

      {/* Near City Layer - Sharpest */}
      <div className="absolute bottom-0 left-0 w-full h-32 z-10">
         <CityLayer count={8} minHeight={5} maxHeight={20} opacity={1} />
      </div>

       {/* Bottom Fade - Removes "chopped" look */}
       <div className="absolute bottom-0 left-0 w-full h-32 bg-gradient-to-t from-black via-black/80 to-transparent z-20" />
    </div>
  )
}
