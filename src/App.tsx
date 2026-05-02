/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  CirclePlay, 
  RotateCcw, 
  ChevronRight, 
  Award, 
  BarChart3, 
  Mic,
  MicOff,
  MessageSquare,
  Sparkles,
  Volume2,
  Ear,
  User
} from 'lucide-react';
import { cn } from './lib/utils';
import { IELTSPart, ExamRound, ExamState, IELTSScore } from './types';
import * as aiService from './services/aiService';
import ReactMarkdown from 'react-markdown';
import confetti from 'canvas-confetti';

export default function App() {
  const [state, setState] = useState<ExamState>({
    currentPart: IELTSPart.PART_1,
    rounds: [],
    status: 'idle',
    targetScore: 7.0,
    accent: 'British',
    voiceGender: 'female',
    enableAudioAnalysis: true,
  });
  const [score, setScore] = useState<IELTSScore | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [currentQuestion, setCurrentQuestion] = useState("");
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [speechRate, setSpeechRate] = useState(1);
  const [prepTime, setPrepTime] = useState(60);
  const [partTime, setPartTime] = useState(300);
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<any>(null);
  const synthRef = useRef<SpeechSynthesis | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  const hasApiKey = !!import.meta.env.VITE_GROQ_API_KEY;

  const PART_DURATIONS = {
    [IELTSPart.PART_1]: 300,
    [IELTSPart.PART_2]: 120,
    [IELTSPart.PART_3]: 300,
  };

  const ACCENTS = [
    { name: 'British', lang: 'en-GB', icon: '🇬🇧' },
    { name: 'American', lang: 'en-US', icon: '🇺🇸' },
  ];

  // Initialize Speech API and MediaRecorder
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (SpeechRecognition) {
        recognitionRef.current = new SpeechRecognition();
        recognitionRef.current.continuous = true;
        recognitionRef.current.interimResults = true;
        recognitionRef.current.lang = 'en-US';

        recognitionRef.current.onresult = (event: any) => {
          let finalTranscript = '';
          for (let i = event.resultIndex; i < event.results.length; ++i) {
            if (event.results[i].isFinal) {
              finalTranscript += event.results[i][0].transcript;
            }
          }
          if (finalTranscript) {
            setTranscript(prev => prev + ' ' + finalTranscript);
          }
        };
      }
      synthRef.current = window.speechSynthesis;
      // Pre-load voices
      if (window.speechSynthesis.onvoiceschanged !== undefined) {
        window.speechSynthesis.onvoiceschanged = () => window.speechSynthesis.getVoices();
      }
      window.speechSynthesis.getVoices();

      // Ask for mic permissions early for MediaRecorder
      navigator.mediaDevices.getUserMedia({ audio: true }).then(stream => {
        const recorder = new MediaRecorder(stream);
        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) audioChunksRef.current.push(e.data);
        };
        mediaRecorderRef.current = recorder;
      }).catch(err => {
        console.error("Microphone access denied for recording:", err);
      });
    }
  }, []);

  const speak = (text: string) => {
    if (!synthRef.current) return;
    synthRef.current.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    
    // Find voice based on chosen accent
    const selectedAccent = ACCENTS.find(a => a.name === state.accent);
    if (selectedAccent) {
      const voices = synthRef.current.getVoices();
      
      // Filter voices by language
      let filteredVoices = voices.filter(v => v.lang.startsWith(selectedAccent.lang));
      if (filteredVoices.length === 0) {
        filteredVoices = voices.filter(v => v.lang.startsWith('en'));
      }

      // Try to find by gender keywords
      const gender = state.voiceGender;
      let genderVoice = filteredVoices.find(v => 
        v.name.toLowerCase().includes(gender) || 
        (gender === 'male' && (v.name.toLowerCase().includes('david') || v.name.toLowerCase().includes('george') || v.name.toLowerCase().includes('daniel'))) ||
        (gender === 'female' && (v.name.toLowerCase().includes('zira') || v.name.toLowerCase().includes('hazel') || v.name.toLowerCase().includes('samantha') || v.name.toLowerCase().includes('victoria')))
      );

      const voice = genderVoice || filteredVoices[0];
      if (voice) utterance.voice = voice;
      utterance.lang = selectedAccent.lang;
    }

    utterance.rate = speechRate;
    utterance.onstart = () => setIsSpeaking(true);
    utterance.onend = () => setIsSpeaking(false);
    synthRef.current.speak(utterance);
  };

  const resetSession = () => {
    if (synthRef.current) synthRef.current.cancel();
    if (recognitionRef.current) recognitionRef.current.stop();
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setState({
      currentPart: IELTSPart.PART_1,
      rounds: [],
      status: 'idle',
      targetScore: state.targetScore,
      accent: state.accent,
      voiceGender: state.voiceGender,
      enableAudioAnalysis: state.enableAudioAnalysis,
    });
    setTranscript("");
    setCurrentQuestion("");
    setIsRecording(false);
    setIsSpeaking(false);
    setIsThinking(false);
    setScore(null);
  };

  const startExam = async () => {
    if (!hasApiKey) {
      setError("GROQ_API_KEY is missing. Please add it to your secrets to start.");
      return;
    }
    setError(null);
    setIsThinking(true);
    setState(prev => ({ ...prev, status: 'examining', rounds: [], currentPart: IELTSPart.PART_1 }));
    setPartTime(PART_DURATIONS[IELTSPart.PART_1]);
    try {
      const firstQ = await aiService.generateQuestion(IELTSPart.PART_1, [], state.targetScore);
      setCurrentQuestion(firstQ);
      speak(firstQ);
    } catch (e: any) {
      setError(e.message || "Failed to start exam");
      setState(prev => ({ ...prev, status: 'idle' }));
    } finally {
      setIsThinking(false);
    }
  };

  const blobToBase64 = (blob: Blob): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64String = (reader.result as string).split(',')[1];
        resolve(base64String);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  };

  const handleNextQuestion = async () => {
    let audioBase64 = "";

    if (isRecording) {
      toggleRecording();
      // Wait a tiny bit for the last chunk
      await new Promise(r => setTimeout(r, 200)); 
    }

    if (state.enableAudioAnalysis && audioChunksRef.current.length > 0) {
      const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
      audioBase64 = await blobToBase64(audioBlob);
      audioChunksRef.current = []; // Clear for next round
    } else {
      audioChunksRef.current = []; // Always clear
    }
    
    const newRound: ExamRound = {
      question: currentQuestion,
      transcript,
      audioData: audioBase64,
      part: state.currentPart,
      timestamp: Date.now()
    };

    const updatedRounds = [...state.rounds, newRound];
    setState(prev => ({ ...prev, rounds: updatedRounds }));
    setTranscript("");

    setIsThinking(true);
    try {
      // Progression Logic
      if (state.currentPart === IELTSPart.PART_1 && updatedRounds.filter(r => r.part === IELTSPart.PART_1).length >= 3) {
        const cue = await aiService.generateCueCard(state.targetScore);
        setState(prev => ({ ...prev, currentPart: IELTSPart.PART_2, status: 'preparing_part2', cueCard: cue }));
        setCurrentQuestion("Here is your cue card. You have one minute to prepare.");
        speak("Here is your cue card. You have one minute to prepare.");
        setPrepTime(60);
      } else if (state.currentPart === IELTSPart.PART_2) {
        setState(prev => ({ ...prev, currentPart: IELTSPart.PART_3 }));
        setPartTime(PART_DURATIONS[IELTSPart.PART_3]);
        const nextQ = await aiService.generateQuestion(IELTSPart.PART_3, updatedRounds, state.targetScore);
        setCurrentQuestion(nextQ);
        speak(nextQ);
      } else if (state.currentPart === IELTSPart.PART_3 && updatedRounds.filter(r => r.part === IELTSPart.PART_3).length >= 3) {
        completeExam(updatedRounds);
      } else {
        const nextQ = await aiService.generateQuestion(state.currentPart, updatedRounds, state.targetScore);
        setCurrentQuestion(nextQ);
        speak(nextQ);
      }
    } catch (e: any) {
      setError(e.message || "Failed to fetch next question");
    } finally {
      setIsThinking(false);
    }
  };

  const completeExam = async (finalRounds: ExamRound[]) => {
    setState(prev => ({ ...prev, status: 'completed' }));
    setIsEvaluating(true);
    try {
      const results = await aiService.evaluateExam(finalRounds, state.targetScore);
      setScore(results);
      confetti({
        particleCount: 150,
        spread: 70,
        origin: { y: 0.6 },
        colors: ['#0f172a', '#334155', '#64748b']
      });
    } catch (e) {
      console.error(e);
      setError("Evaluation failed. Please check your API keys and internet connection.");
    } finally {
      setIsEvaluating(false);
    }
  };

  const toggleRecording = () => {
    if (!recognitionRef.current) return;
    if (isRecording) {
      recognitionRef.current.stop();
      if (state.enableAudioAnalysis && mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    } else {
      audioChunksRef.current = [];
      recognitionRef.current.start();
      if (state.enableAudioAnalysis && mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.start();
      }
    }
    setIsRecording(!isRecording);
  };

  // Timer for Part 2 Prep and Part Durations
  useEffect(() => {
    let timer: any;
    if (state.status === 'preparing_part2' && prepTime > 0) {
      timer = setInterval(() => setPrepTime(p => p - 1), 1000);
    } else if (prepTime === 0 && state.status === 'preparing_part2') {
      setState(prev => ({ ...prev, status: 'examining' }));
      setPartTime(PART_DURATIONS[IELTSPart.PART_2]);
      const q = "Please start speaking now. You have 2 minutes.";
      setCurrentQuestion(q);
      speak(q);
    }

    if (state.status === 'examining' && partTime > 0) {
      timer = setInterval(() => setPartTime(p => p - 1), 1000);
    }

    return () => clearInterval(timer);
  }, [state.status, prepTime, partTime]);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 font-sans selection:bg-slate-200">
      {/* Navbar */}
      <nav className="fixed top-0 w-full bg-white/80 backdrop-blur-md border-bottom border-slate-200 z-50 px-6 py-4 flex justify-between items-center">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 bg-slate-900 rounded-lg flex items-center justify-center">
            <Sparkles className="w-5 h-5 text-white" />
          </div>
          <span className="font-bold text-xl tracking-tight">BandFluent AI</span>
        </div>
        <div className="flex bg-slate-100 rounded-full p-1 gap-1">
          {state.status !== 'idle' ? (
            <button 
              onClick={resetSession}
              className="flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-bold bg-white text-rose-600 shadow-sm transition-all hover:bg-rose-50"
            >
              <RotateCcw className="w-3 h-3" />
              Exit Session
            </button>
          ) : (
            Object.values(IELTSPart).map(part => (
              <div 
                key={part}
                className={cn(
                  "px-4 py-1.5 rounded-full text-xs font-semibold uppercase tracking-wider transition-all",
                  state.currentPart === part ? "bg-white text-slate-900 shadow-sm" : "text-slate-400"
                )}
              >
                {part.replace('_', ' ')}
              </div>
            ))
          )}
        </div>

        <div className="flex items-center gap-4 bg-slate-100 rounded-2xl px-4 py-2 border border-slate-200">
          <div className="flex items-center gap-2">
            <Volume2 className="w-4 h-4 text-slate-500" />
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest hidden md:block">Speed</span>
          </div>
          <input 
            type="range"
            min="0.5"
            max="2"
            step="0.1"
            value={speechRate}
            onChange={(e) => setSpeechRate(parseFloat(e.target.value))}
            className="w-24 accent-slate-900 cursor-pointer"
          />
          <span className="text-[10px] font-mono font-bold text-slate-600 min-w-[24px]">
            {speechRate.toFixed(1)}x
          </span>
        </div>
      </nav>

      <main className="pt-24 pb-12 px-6 max-w-4xl mx-auto min-h-[80vh]">
        <AnimatePresence mode="wait">
          {state.status === 'idle' && (
            <motion.div 
              key="landing"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="text-center py-20"
            >
              <h1 className="text-6xl font-extrabold tracking-tighter mb-6 bg-gradient-to-b from-slate-900 to-slate-600 bg-clip-text text-transparent">
                Master the IELTS Speaking Exam with AI.
              </h1>
              <p className="text-slate-500 text-xl max-w-xl mx-auto mb-12 leading-relaxed">
                Realistic mock tests, instant feedback, and detailed band-score analysis. 
                Experience a stress-free simulation powered by AI.
              </p>

              {error && (
                <div className="mb-8 p-4 bg-rose-50 border border-rose-100 text-rose-600 rounded-2xl text-sm font-medium animate-in fade-in slide-in-from-top-4 duration-300">
                  {error}
                </div>
              )}

              <div className="mb-6 flex flex-col items-center gap-4">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-widest">Examiner's Accent</span>
                <div className="flex flex-wrap justify-center gap-3">
                  {ACCENTS.map(accent => (
                    <button
                      key={accent.name}
                      onClick={() => setState(prev => ({ ...prev, accent: accent.name }))}
                      className={cn(
                        "px-8 py-3 rounded-2xl font-bold text-sm transition-all active:scale-95 flex items-center gap-2 border",
                        state.accent === accent.name 
                          ? "bg-slate-900 text-white border-slate-900 shadow-xl shadow-slate-200" 
                          : "bg-white text-slate-600 border-slate-200 hover:border-slate-300"
                      )}
                    >
                      <span className="text-lg">{accent.icon}</span>
                      {accent.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mb-8 flex flex-col items-center gap-4">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-widest">Voice Gender</span>
                <div className="flex justify-center gap-3">
                  {(['female', 'male'] as const).map(gender => (
                    <button
                      key={gender}
                      onClick={() => setState(prev => ({ ...prev, voiceGender: gender }))}
                      className={cn(
                        "px-8 py-3 rounded-2xl font-bold text-sm transition-all active:scale-95 flex items-center gap-2 border capitalize",
                        state.voiceGender === gender 
                          ? "bg-slate-900 text-white border-slate-900 shadow-xl shadow-slate-200" 
                          : "bg-white text-slate-600 border-slate-200 hover:border-slate-300"
                      )}
                    >
                      {gender === 'female' ? <User className="w-4 h-4 text-rose-400" /> : <User className="w-4 h-4 text-blue-400" />}
                      {gender}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mb-8 flex flex-col items-center gap-4">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-widest">Acoustic Analysis</span>
                <button
                   onClick={() => setState(prev => ({ ...prev, enableAudioAnalysis: !prev.enableAudioAnalysis }))}
                   className={cn(
                     "flex items-center gap-3 px-8 py-4 rounded-2xl font-bold text-sm transition-all border",
                     state.enableAudioAnalysis 
                       ? "bg-indigo-50 text-indigo-600 border-indigo-200 shadow-sm" 
                       : "bg-white text-slate-400 border-slate-200"
                   )}
                 >
                   {state.enableAudioAnalysis ? <Mic className="w-4 h-4 animate-pulse" /> : <MicOff className="w-4 h-4" />}
                   {state.enableAudioAnalysis ? "Pronunciation Analysis Enabled" : "Pronunciation Analysis Disabled"}
                 </button>
              </div>

              <div className="mb-12 flex flex-col items-center gap-4">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-widest">Select Target Band Score</span>
                <div className="flex flex-wrap justify-center gap-3">
                  {[5.0, 5.5, 6.0, 6.5, 7.0, 7.5, 8.0, 8.5, 9.0].map(score => (
                    <button
                      key={score}
                      onClick={() => setState(prev => ({ ...prev, targetScore: score }))}
                      className={cn(
                        "w-14 h-14 rounded-2xl font-black text-lg transition-all active:scale-90 flex items-center justify-center border",
                        state.targetScore === score 
                          ? "bg-slate-900 text-white border-slate-900 shadow-xl shadow-slate-200" 
                          : "bg-white text-slate-400 border-slate-100 hover:border-slate-200"
                      )}
                    >
                      {score.toFixed(1)}
                    </button>
                  ))}
                </div>
              </div>

              {!hasApiKey && (
                <div className="mb-8 p-6 bg-amber-50 border border-amber-100 rounded-3xl text-left max-w-xl mx-auto">
                   <h4 className="flex items-center gap-2 font-bold text-amber-800 mb-2">
                     <Sparkles className="w-4 h-4" />
                     Action Required: Set up Groq API Key
                   </h4>
                   <p className="text-amber-700 text-sm leading-relaxed mb-4">
                     To use BandFluent AI, you need a free Groq API key.
                   </p>
                   <ol className="text-amber-700 text-xs space-y-2 list-decimal list-inside">
                     <li>Go to <a href="https://console.groq.com/" target="_blank" rel="noopener noreferrer" className="underline font-bold">Groq Console</a> and create a free account.</li>
                     <li>Generate an API key.</li>
                     <li>Open the <strong>Secrets</strong> panel in AI Studio and add <code>GROQ_API_KEY</code> with your key.</li>
                   </ol>
                </div>
              )}

              <button 
                id="start-exam-btn"
                onClick={startExam}
                className="group relative inline-flex items-center gap-3 bg-slate-900 text-white px-10 py-5 rounded-2xl font-bold text-lg hover:bg-slate-800 transition-all active:scale-95 shadow-2xl shadow-slate-200"
              >
                Start Practice Session
                <ChevronRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
              </button>

              <div className="mt-24 grid grid-cols-1 md:grid-cols-3 gap-8 text-left">
                {[
                  { icon: Mic, title: "Natural Conversation", desc: "Speak naturally with our responsive AI examiner." },
                  { icon: BarChart3, title: "Band Scoring", desc: "Get estimated scores for grammar, lexical, and fluency." },
                  { icon: Award, title: "Official Criteria", desc: "Evaluated using the official IELTS Speaking Band Descriptors." }
                ].map((feature, i) => (
                  <div key={i} className="p-6 bg-white border border-slate-100 rounded-3xl shadow-sm hover:shadow-md transition-shadow">
                    <div className="w-12 h-12 bg-slate-50 rounded-2xl flex items-center justify-center mb-4">
                      <feature.icon className="w-6 h-6 text-slate-600" />
                    </div>
                    <h3 className="font-bold text-lg mb-2">{feature.title}</h3>
                    <p className="text-slate-500 text-sm leading-relaxed">{feature.desc}</p>
                  </div>
                ))}
              </div>
            </motion.div>
          )}

          {state.status === 'preparing_part2' && (
            <motion.div 
              key="prep"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="bg-white rounded-[2.5rem] border border-slate-100 p-12 shadow-xl text-center"
            >
              <div className="mb-8">
                <span className="bg-slate-100 text-slate-500 px-4 py-1.5 rounded-full text-xs font-bold uppercase tracking-widest">
                  Part 2: Preparation
                </span>
                <div className="text-6xl font-black tabular-nums mt-4 text-slate-900">
                  {Math.floor(prepTime / 60)}:{String(prepTime % 60).padStart(2, '0')}
                </div>
              </div>
              
              <div className="bg-slate-50 p-8 rounded-3xl text-left border border-slate-200 mb-8 max-w-2xl mx-auto">
                <h3 className="text-xl font-bold mb-4 flex items-center gap-2">
                  <MessageSquare className="w-5 h-5" />
                  Your Cue Card
                </h3>
                <div className="prose prose-slate max-w-none">
                  <ReactMarkdown>{state.cueCard || ""}</ReactMarkdown>
                </div>
              </div>

              <p className="text-slate-400 text-sm animate-pulse">Preparation in progress...</p>
            </motion.div>
          )}

          {state.status === 'examining' && (
            <motion.div 
              key="exam"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex flex-col gap-8"
            >
              <div className="bg-slate-900 text-white rounded-[2.5rem] p-12 shadow-2xl relative overflow-hidden">
                <div className="absolute top-0 left-0 w-full h-1 bg-white/10">
                  <motion.div 
                    initial={{ width: '100%' }}
                    animate={{ width: `${(partTime / (PART_DURATIONS[state.currentPart] || 300)) * 100}%` }}
                    className="h-full bg-white/40"
                    transition={{ ease: "linear" }}
                  />
                </div>
                <div className="absolute top-0 right-0 p-8 opacity-10">
                  <Volume2 className="w-48 h-48" />
                </div>
                
                <div className="relative z-10">
                  <div className="flex justify-between items-start mb-4">
                    <div className="flex flex-col gap-2">
                      <label className="text-slate-400 text-xs font-bold uppercase tracking-widest block">
                        Examiner
                      </label>
                      <div className={cn(
                        "inline-flex items-center gap-2 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-tighter transition-all min-w-[100px]",
                        isThinking ? "bg-amber-500/20 text-amber-500" :
                        isSpeaking ? "bg-blue-500/20 text-blue-500" :
                        isRecording ? "bg-green-500/20 text-green-500" :
                        "bg-white/10 text-white/40"
                      )}>
                        <div className={cn(
                          "w-1.5 h-1.5 rounded-full shrink-0",
                          isThinking ? "bg-amber-500 opacity-50" :
                          isSpeaking ? "bg-blue-500 animate-pulse" :
                          isRecording ? "bg-green-500" :
                          "bg-white/20"
                        )} />
                        <span className="truncate">
                          {isThinking ? "Thinking..." : isSpeaking ? "Speaking" : isRecording ? "Listening" : "Ready"}
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-col items-end">
                      <div className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-1">Section Time</div>
                      <div className={cn(
                        "text-2xl font-black tabular-nums transition-colors",
                        partTime < 30 ? "text-rose-400 animate-pulse" : "text-white"
                      )}>
                        {Math.floor(partTime / 60)}:{String(partTime % 60).padStart(2, '0')}
                      </div>
                    </div>
                  </div>
                  <h2 className="text-3xl font-bold leading-tight mb-8 min-h-[4em] flex items-center">
                    <motion.span
                      key={currentQuestion}
                      initial={{ opacity: 0.9 }}
                      animate={{ opacity: 1 }}
                      className={cn(isSpeaking && "text-slate-200 transition-colors duration-500")}
                    >
                      {currentQuestion}
                    </motion.span>
                  </h2>
                  
                  <div className="flex gap-2">
                    {[1, 2, 3, 4, 5].map(i => (
                      <motion.div 
                        key={i}
                        animate={{ height: isSpeaking ? [8, 16, 8] : 8 }}
                        transition={{ duration: 0.5, repeat: Infinity, delay: i * 0.1 }}
                        className="w-1 bg-white/30 rounded-full"
                      />
                    ))}
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-[2.5rem] border border-slate-100 p-12 shadow-xl">
                 <div className="flex items-center justify-between mb-8">
                    <label className="text-slate-400 text-xs font-bold uppercase tracking-widest">
                      Your Response
                    </label>
                    {isRecording && (
                      <div className="flex items-center gap-2 text-rose-500 font-bold text-xs uppercase tracking-tighter">
                        <div className="w-2 h-2 bg-rose-500 rounded-full animate-pulse" />
                        Listening...
                      </div>
                    )}
                 </div>

                 <div className="min-h-[120px] text-xl text-slate-600 mb-12">
                   {transcript || (
                     <span className="text-slate-300 italic">
                       {isRecording ? "Transcribing your speech in real-time..." : "Click the microphone to start speaking"}
                     </span>
                   )}
                 </div>

                 <div className="flex items-center justify-center gap-6">
                    <button 
                      id="mic-toggle-btn"
                      onClick={toggleRecording}
                      disabled={isSpeaking}
                      className={cn(
                        "w-20 h-20 rounded-full flex items-center justify-center transition-all active:scale-90",
                        isRecording ? "bg-rose-500 text-white shadow-lg shadow-rose-200" : "bg-slate-100 text-slate-400 hover:bg-slate-200"
                      )}
                    >
                      {isRecording ? <MicOff className="w-8 h-8" /> : <Mic className="w-8 h-8 text-slate-900" />}
                    </button>

                    <button 
                      id="next-question-btn"
                      onClick={handleNextQuestion}
                      disabled={!transcript || isRecording}
                      className="inline-flex items-center gap-2 bg-slate-900 text-white px-8 py-4 rounded-2xl font-bold hover:bg-slate-800 transition-all disabled:opacity-30 disabled:cursor-not-allowed shadow-xl shadow-slate-200"
                    >
                      Next Step
                      <ChevronRight className="w-4 h-4" />
                    </button>
                 </div>
              </div>
            </motion.div>
          )}

          {state.status === 'completed' && (
            <motion.div 
              key="results"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="pb-20"
            >
              {isEvaluating ? (
                <div className="text-center py-20 flex flex-col items-center">
                  <div className="w-20 h-20 border-4 border-slate-100 border-t-slate-900 rounded-full animate-spin mb-8" />
                  <h2 className="text-2xl font-bold mb-2">Analyzing your performance</h2>
                  <p className="text-slate-500">Gemini is evaluating your fluency, grammar, and pronunciation...</p>
                </div>
              ) : score && (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                  <div className="lg:col-span-1 flex flex-col gap-8">
                    <div className="bg-slate-900 text-white p-12 rounded-[2.5rem] shadow-2xl text-center flex flex-col items-center justify-center">
                      <Award className="w-12 h-12 mb-4 text-slate-400" />
                      <div className="text-xs font-bold uppercase tracking-widest text-slate-400 mb-2">Overall Band</div>
                      <div className="text-8xl font-black mb-6">{score.overall}</div>
                      <button 
                        onClick={resetSession}
                        className="w-full flex items-center justify-center gap-2 bg-white/10 hover:bg-white/20 px-6 py-3 rounded-xl font-bold transition-all"
                      >
                        <RotateCcw className="w-4 h-4" />
                        Start New Session
                      </button>
                    </div>

                    <div className="bg-white border border-slate-100 p-8 rounded-[2.5rem] shadow-sm flex flex-col gap-6">
                      {[
                        { label: "Fluency", val: score.fluency },
                        { label: "Lexical", val: score.lexical },
                        { label: "Grammar", val: score.grammar },
                        { label: "Pronunciation", val: score.pronunciation },
                      ].map(item => (
                        <div key={item.label}>
                          <div className="flex justify-between items-center mb-2">
                            <span className="text-sm font-bold text-slate-500">{item.label}</span>
                            <span className="text-sm font-black text-slate-900">{item.val}</span>
                          </div>
                          <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                            <motion.div 
                              initial={{ width: 0 }}
                              animate={{ width: `${(item.val / 9) * 100}%` }}
                              className="h-full bg-slate-900"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="lg:col-span-2 flex flex-col gap-8">
                    <div className="bg-white border border-slate-100 p-12 rounded-[2.5rem] shadow-sm">
                      <h3 className="text-2xl font-bold mb-8 flex items-center gap-3">
                        <MessageSquare className="w-6 h-6 text-slate-400" />
                        Examiner's Feedback
                      </h3>
                      <div className="prose prose-slate max-w-none prose-p:text-slate-600 prose-li:text-slate-600">
                        <ReactMarkdown>{score.feedback}</ReactMarkdown>
                      </div>
                    </div>

                    <div className="bg-white border border-slate-100 p-12 rounded-[2.5rem] shadow-sm">
                      <h3 className="text-2xl font-bold mb-8 flex items-center gap-3">
                        <Ear className="w-6 h-6 text-slate-400" />
                        Pronunciation Analysis
                      </h3>
                      <div className="prose prose-slate max-w-none prose-p:text-slate-600 prose-li:text-slate-600">
                        <ReactMarkdown>{score.pronunciationFeedback}</ReactMarkdown>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <footer className="fixed bottom-0 w-full px-8 py-6 flex justify-between items-center text-[10px] uppercase font-bold tracking-widest text-slate-400 pointer-events-none">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <div className="w-1.5 h-1.5 bg-green-500 rounded-full" />
            AI EXAMINER ACTIVE
          </div>
          <div className="flex items-center gap-2">
            <Ear className="w-3 h-3" />
            STT READY
          </div>
        </div>
        <div>BANDFLUENT AI — BETA V1.0</div>
      </footer>
    </div>
  );
}
