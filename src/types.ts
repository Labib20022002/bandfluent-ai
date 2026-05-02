/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export enum IELTSPart {
  PART_1 = 'PART_1',
  PART_2 = 'PART_2',
  PART_3 = 'PART_3',
}

export interface IELTSScore {
  overall: number;
  fluency: number;
  lexical: number;
  grammar: number;
  pronunciation: number;
  feedback: string;
  pronunciationFeedback: string;
}

export interface ExamRound {
  question: string;
  transcript: string;
  audioData?: string; // Base64 encoded audio for analysis
  part: IELTSPart;
  timestamp: number;
}

export interface ExamState {
  currentPart: IELTSPart;
  rounds: ExamRound[];
  status: 'idle' | 'pre-test' | 'examining' | 'preparing_part2' | 'completed';
  cueCard?: string;
  targetScore: number;
  accent: string;
  voiceGender: 'male' | 'female';
  enableAudioAnalysis: boolean;
}
