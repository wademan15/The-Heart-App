import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Database, Search, X, ChevronRight, ChevronDown, GraduationCap, Zap, Layers, ArrowRight } from 'lucide-react';
import { definitions } from '../../data/glossary';

interface Props {
  mode: any;
  theme: any;
  onClose: () => void;
}

export const DiagnosticsInfo: React.FC<Props> = ({ mode, theme, onClose }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set());
  const [isPhysicistMode, setIsPhysicistMode] = useState(false);
  
  // Refs for scroll spy
  const sectionRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const railRef = useRef<HTMLDivElement>(null);

  // Helper to generate safe IDs for scroll targets
  const getCatId = (name: string) => name.replace(/\s+/g, '_').replace(/[^\w]/g, '');
  const getShortName = (name: string) => name.split('(')[0].trim();

  // FILTER LOGIC
  const filteredDefinitions = useMemo(() => {
    if (!searchTerm) return definitions;
    const lowerTerm = searchTerm.toLowerCase();

    return definitions.map(cat => ({
      ...cat,
      metrics: cat.metrics.filter(m => 
        m.name.toLowerCase().includes(lowerTerm) ||
        m.b.toLowerCase().includes(lowerTerm) ||
        m.i.toLowerCase().includes(lowerTerm) ||
        m.a.toLowerCase().includes(lowerTerm) ||
        m.eq.toLowerCase().includes(lowerTerm) ||
        (m.module && m.module.toLowerCase().includes(lowerTerm))
      )
    })).filter(cat => cat.metrics.length > 0);
  }, [searchTerm]);

  // AUTO-EXPAND ON SEARCH
  useEffect(() => {
      if (searchTerm) {
          const allCats = new Set(filteredDefinitions.map(d => d.category));
          setExpandedCategories(allCats);
      }
  }, [searchTerm, filteredDefinitions]);

  // SCROLL SPY EFFECT
  useEffect(() => {
    if (searchTerm) return; // Disable spy during search

    const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                setActiveCategory(entry.target.id);
                
                // Manual Scroll Logic for Rail (Prevents Page Jump)
                const railItem = document.getElementById(`nav_${entry.target.id}`);
                const railContainer = railRef.current;
                
                if (railItem && railContainer) {
                    const itemLeft = railItem.offsetLeft;
                    const itemWidth = railItem.offsetWidth;
                    const containerWidth = railContainer.offsetWidth;
                    const containerScroll = railContainer.scrollLeft;

                    // Check if out of view
                    if (itemLeft < containerScroll || (itemLeft + itemWidth) > (containerScroll + containerWidth)) {
                        railContainer.scrollTo({
                            left: itemLeft - (containerWidth / 2) + (itemWidth / 2),
                            behavior: 'smooth'
                        });
                    }
                }
            }
        });
    }, {
        root: null,
        rootMargin: '-20% 0px -60% 0px', // Trigger when section hits top-mid of viewport
        threshold: 0
    });

    Object.values(sectionRefs.current).forEach(el => {
        if (el) observer.observe(el as Element);
    });

    return () => observer.disconnect();
  }, [searchTerm, filteredDefinitions]);

  const scrollToCategory = (catId: string, categoryName: string) => {
      const el = sectionRefs.current[catId];
      // Auto-expand target
      setExpandedCategories(prev => new Set(prev).add(categoryName));
      if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          setActiveCategory(catId);
      }
  };

  const toggleCategory = (categoryName: string) => {
      setExpandedCategories(prev => {
          const next = new Set(prev);
          if (next.has(categoryName)) next.delete(categoryName);
          else next.add(categoryName);
          return next;
      });
  };

  return (
    <div className="flex flex-col h-full overflow-hidden bg-[#020617]">
      {/* FIXED HEADER SECTION */}
      <div className="shrink-0 border-b border-slate-800 bg-[#020617] z-20">
        
        {/* SEARCH & TOGGLE ROW */}
        <div className="px-4 pb-4 pt-2">
            <div className="flex gap-3">
                <div className="relative flex-1 group">
                    <input 
                        type="text"
                        placeholder="Search metrics & physics..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="w-full pl-10 pr-10 py-3 rounded-xl bg-slate-900 border border-slate-700 text-sm font-medium text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500/50 focus:ring-1 focus:ring-emerald-500/20 transition-all"
                    />
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 group-focus-within:text-emerald-400 transition-colors" size={16} />
                    {searchTerm && (
                        <button 
                            onClick={() => setSearchTerm('')}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white transition-colors"
                        >
                            <X size={16} />
                        </button>
                    )}
                </div>
                
                <button 
                    onClick={() => setIsPhysicistMode(!isPhysicistMode)}
                    className={`px-4 rounded-xl border transition-all flex items-center justify-center ${isPhysicistMode ? 'bg-purple-500/20 border-purple-500/50 text-purple-400' : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white hover:bg-slate-700'}`}
                    title={isPhysicistMode ? "Physicist Mode (Advanced)" : "Intuitive Mode (Simple)"}
                >
                    {isPhysicistMode ? <GraduationCap size={20} /> : <Zap size={20} />}
                </button>

                <button 
                    onClick={onClose}
                    className="px-4 rounded-xl bg-slate-800 border border-slate-700 text-slate-400 hover:text-white hover:bg-red-500/20 hover:border-red-500/50 transition-all flex items-center justify-center"
                    title="Close Matrix"
                >
                    <X size={20} />
                </button>
            </div>
        </div>

        {/* CATEGORY RAIL */}
        {!searchTerm && (
            <div 
                ref={railRef}
                className="flex items-center gap-2 px-4 pb-4 overflow-x-auto scrollbar-hide select-none mask-fade-right"
            >
                {definitions.map((def, i) => {
                    const catId = getCatId(def.category);
                    const isActive = activeCategory === catId;
                    
                    return (
                        <button
                            key={i}
                            id={`nav_${catId}`}
                            onClick={() => scrollToCategory(catId, def.category)}
                            className={`
                                flex items-center gap-2 px-4 py-2 rounded-full border text-[10px] font-bold uppercase tracking-wider whitespace-nowrap transition-all duration-300
                                ${isActive 
                                    ? 'bg-emerald-500/10 border-emerald-500 text-emerald-400 shadow-[0_0_15px_rgba(16,185,129,0.2)]' 
                                    : 'bg-slate-900 border-slate-800 text-slate-500 hover:text-slate-300 hover:bg-slate-800'
                                }
                            `}
                        >
                            <def.icon size={12} className={isActive ? "text-emerald-400" : "opacity-70"} />
                            {getShortName(def.category)}
                        </button>
                    );
                })}
            </div>
        )}
      </div>

      {/* SCROLLABLE CONTENT */}
      <div className="flex-1 overflow-y-auto p-6 space-y-6 pb-32 scrollbar-thin scrollbar-thumb-slate-800 scrollbar-track-transparent">
        
        {/* MASTER ARCHIVE CARD */}
        {filteredDefinitions.length > 0 && !searchTerm && (
            <div className="relative p-6 rounded-2xl bg-gradient-to-br from-emerald-900/10 to-slate-900 border border-emerald-500/20 overflow-hidden group">
                <div className="absolute top-0 right-0 p-4 opacity-[0.03] group-hover:opacity-10 transition-opacity duration-700 pointer-events-none transform scale-150 origin-top-right">
                    <Database size={200} className="text-emerald-500" />
                </div>
                
                <div className="relative z-10 flex flex-col gap-4">
                    <div className="flex items-start gap-4">
                        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 shadow-[0_0_15px_rgba(16,185,129,0.1)]">
                            <Database size={28} />
                        </div>
                        <div className="flex-1 pt-1">
                            <h2 className="text-lg font-black text-white uppercase tracking-[0.2em] mb-1">The Master Archive</h2>
                            <p className="text-[10px] text-emerald-500/80 uppercase tracking-widest font-mono">Protocol v2.4 Lexicon • {definitions.reduce((acc, cat) => acc + cat.metrics.length, 0)} Entries</p>
                        </div>
                    </div>
                    
                    <p className="text-sm text-slate-400 leading-relaxed font-medium max-w-2xl">
                        This is the complete lexicon of the He'Art Protocol. 
                        {isPhysicistMode 
                            ? <span className="text-purple-300 block mt-2"> You are in <strong className="text-white">Physicist Mode</strong>. Equations, mechanisms, and raw physics are exposed.</span>
                            : <span className="text-slate-400 block mt-2"> You are in <strong className="text-white">Intuitive Mode</strong>. Focusing on actionable insights and metaphors.</span>
                        }
                    </p>
                </div>
            </div>
        )}

        {/* EMPTY STATE */}
        {filteredDefinitions.length === 0 && (
            <div className="flex flex-col items-center justify-center py-20 opacity-50">
                <Search size={48} className="text-slate-600 mb-4" />
                <p className="text-sm font-bold uppercase tracking-widest text-slate-500">No Metrics Found</p>
                <p className="text-xs text-slate-600 mt-2">Try searching for "Vagal", "Coherence", or "Entropy"</p>
            </div>
        )}

        {/* DEFINITIONS LIST */}
        {filteredDefinitions.map((def, i) => {
          const catId = getCatId(def.category);
          const isExpanded = expandedCategories.has(def.category);
          
          return (
            <div 
                key={i} 
                id={catId}
                ref={(el) => { sectionRefs.current[catId] = el; }}
                className={`rounded-xl border border-slate-800 bg-slate-900/40 overflow-hidden transition-all duration-300 ${isExpanded ? 'ring-1 ring-slate-700' : 'hover:border-slate-700'}`}
            >
                {/* ACCORDION HEADER */}
                <button 
                    onClick={() => toggleCategory(def.category)}
                    className={`w-full flex items-center justify-between p-5 ${isExpanded ? 'bg-white/[0.02]' : 'hover:bg-white/[0.02]'} transition-colors`}
                >
                    <div className="flex items-center gap-4">
                        <div className={`p-2 rounded-lg ${isExpanded ? 'bg-emerald-500/10 text-emerald-400' : 'bg-slate-800 text-slate-500'}`}>
                            <def.icon size={20} />
                        </div>
                        <div className="text-left">
                            <h3 className="text-sm font-bold uppercase tracking-widest text-slate-200">{def.category}</h3>
                            <span className="text-[10px] text-slate-500 font-mono">{def.metrics.length} metrics</span>
                        </div>
                    </div>
                    {isExpanded ? <ChevronDown size={18} className="text-slate-500" /> : <ChevronRight size={18} className="text-slate-500" />}
                </button>
                
                {/* CONTENT BODY */}
                {isExpanded && (
                    <div className="border-t border-slate-800 divide-y divide-slate-800/50">
                        {def.metrics.map((m) => (
                            <div key={m.id} className="p-5 hover:bg-white/[0.02] transition-colors group">
                                <div className="flex flex-col md:flex-row gap-6">
                                    
                                    {/* METRIC HEADER */}
                                    <div className="md:w-1/3 space-y-3">
                                        <div>
                                            <div className="flex items-center gap-2 mb-1">
                                                <div className="text-sm font-bold text-white group-hover:text-emerald-400 transition-colors">{m.name}</div>
                                                <div className="px-1.5 py-0.5 rounded bg-slate-800 text-[9px] font-mono text-slate-400 border border-slate-700">{m.id}</div>
                                            </div>
                                            {m.module && (
                                                <div className="inline-flex items-center gap-1.5 text-[10px] font-medium text-slate-500">
                                                    <Layers size={10} /> {m.module}
                                                </div>
                                            )}
                                        </div>
                                        
                                        {isPhysicistMode && (
                                            <div className="p-3 bg-black/30 rounded-lg border border-slate-800 font-mono text-[10px] text-slate-400 break-all">
                                                <span className="block text-[8px] font-bold text-slate-600 uppercase mb-1">Equation</span>
                                                {m.eq}
                                            </div>
                                        )}
                                    </div>

                                    {/* METRIC BODY */}
                                    <div className="md:w-2/3 space-y-4">
                                        <div>
                                            <p className="text-xs font-medium text-slate-300 leading-relaxed">{m.b}</p>
                                        </div>
                                        
                                        <div className="grid grid-cols-1 gap-3">
                                            {isPhysicistMode && (
                                                <div className="bg-slate-800/30 p-3 rounded-lg border border-slate-700/50">
                                                    <div className="flex items-center gap-2 mb-1 text-slate-400">
                                                        <GraduationCap size={12} />
                                                        <span className="text-[9px] font-bold uppercase tracking-widest">Mechanism</span>
                                                    </div>
                                                    <p className="text-[10px] text-slate-400 leading-relaxed">{m.i}</p>
                                                </div>
                                            )}
                                            
                                            <div className="bg-emerald-900/10 p-3 rounded-lg border border-emerald-500/10">
                                                <div className="flex items-center gap-2 mb-1 text-emerald-500">
                                                    <Zap size={12} />
                                                    <span className="text-[9px] font-bold uppercase tracking-widest">Actionable Insight</span>
                                                </div>
                                                <p className="text-[10px] text-emerald-200/80 leading-relaxed">{m.a}</p>
                                            </div>
                                        </div>
                                    </div>

                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
          );
        })}
      </div>
    </div>
  );
};