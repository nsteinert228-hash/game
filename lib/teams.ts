// ESPN roster IDs, scoreboard abbreviations and team-inspired accessible poster colours.
const teams: Record<string, [number, string, string, string]> = {
  "Atlanta Hawks": [1,"ATL","#9c1026","#ffce33"],
  "Boston Celtics": [2,"BOS","#006747","#d8b475"],
  "Brooklyn Nets": [17,"BKN","#191b23","#e2e6eb"],
  "Charlotte Hornets": [30,"CHA","#342463","#13c2c2"],
  "Chicago Bulls": [4,"CHI","#a90b33","#111320"],
  "Cleveland Cavaliers": [5,"CLE","#790632","#ffcb45"],
  "Dallas Mavericks": [6,"DAL","#064b8c","#abbac6"],
  "Denver Nuggets": [7,"DEN","#112a4b","#fec524"],
  "Detroit Pistons": [8,"DET","#123b81","#f6334b"],
  "Golden State Warriors": [9,"GSW","#164eb3","#ffc72c"],
  "Houston Rockets": [10,"HOU","#af1036","#c7ccd8"],
  "Indiana Pacers": [11,"IND","#022d59","#fdbb30"],
  "LA Clippers": [12,"LAC","#142449","#fe4050"],
  "Los Angeles Lakers": [13,"LAL","#532482","#fdb927"],
  "Memphis Grizzlies": [29,"MEM","#192d55","#83b5e1"],
  "Miami Heat": [14,"MIA","#90002e","#ffb81c"],
  "Milwaukee Bucks": [15,"MIL","#06492b","#eee1c6"],
  "Minnesota Timberwolves": [16,"MIN","#0d3258","#93ce40"],
  "New Orleans Pelicans": [3,"NOP","#10253f","#bda677"],
  "New York Knicks": [18,"NYK","#074da3","#ff8026"],
  "Oklahoma City Thunder": [25,"OKC","#07548e","#ff673d"],
  "Orlando Magic": [19,"ORL","#07528a","#c6cdd3"],
  "Philadelphia 76ers": [20,"PHI","#06489c","#f33b54"],
  "Phoenix Suns": [21,"PHX","#291662","#ff8030"],
  "Portland Trail Blazers": [22,"POR","#1c1e27","#ef4146"],
  "Sacramento Kings": [23,"SAC","#542984","#bec6ce"],
  "San Antonio Spurs": [24,"SAS","#171d26","#c4ced4"],
  "Toronto Raptors": [28,"TOR","#ac1134","#14151c"],
  "Utah Jazz": [26,"UTA","#321976","#85d4ff"],
  "Washington Wizards": [27,"WAS","#052b50","#f14756"],
};

export function teamFor(name: string) {
  const key = name === "Los Angeles Clippers" ? "LA Clippers" : name;
  if (!Object.hasOwn(teams, key)) return null;
  const [id, code, primary, secondary] = teams[key];
  return { id, code, primary, secondary };
}

export interface Portrait { id: string; jersey?: string; position?: string }
