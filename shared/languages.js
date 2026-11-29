// 前端展示、指标适用范围与服务端白名单共用的语言目录。
export const languages = [
  {
    id: 'cpp',
    name: 'C++17',
    editor: 'cpp',
    filename: 'main.cpp',
    analysis: 'clang',
    increment: true,
    tinyMemory: true,
  },
  {
    id: 'c',
    name: 'C17',
    editor: 'c',
    filename: 'main.c',
    analysis: 'clang',
    increment: true,
    tinyMemory: true,
  },
  { id: 'python', name: 'Python 3', editor: 'python', filename: 'main.py', analysis: 'python' },
  { id: 'java', name: 'Java 21', editor: 'java', filename: 'Main.java' },
  { id: 'javascript', name: 'JavaScript', editor: 'javascript', filename: 'main.js' },
  { id: 'typescript', name: 'TypeScript', editor: 'typescript', filename: 'main.ts' },
  { id: 'go', name: 'Go', editor: 'go', filename: 'main.go' },
  { id: 'rust', name: 'Rust 2021', editor: 'rust', filename: 'main.rs', tinyMemory: true },
  { id: 'csharp', name: 'C# (Mono)', editor: 'csharp', filename: 'Main.cs' },
  { id: 'kotlin', name: 'Kotlin', editor: 'kotlin', filename: 'Main.kt' },
  { id: 'swift', name: 'Swift', editor: 'swift', filename: 'main.swift' },
  { id: 'php', name: 'PHP 8', editor: 'php', filename: 'main.php' },
  { id: 'ruby', name: 'Ruby', editor: 'ruby', filename: 'main.rb' },
  { id: 'lua', name: 'Lua 5.4', editor: 'lua', filename: 'main.lua' },
  { id: 'perl', name: 'Perl', editor: 'perl', filename: 'main.pl' },
  { id: 'r', name: 'R', editor: 'r', filename: 'main.r' },
  { id: 'bash', name: 'Bash', editor: 'shell', filename: 'main.sh' },
]

export const templates = {
  cpp: '#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n  \n  return 0;\n}\n',
  c: '#include <stdio.h>\n\nint main(void) {\n  \n  return 0;\n}\n',
  python: 'import sys\n\ntext = sys.stdin.read()\n',
  java: `import java.io.*;
import java.util.*;

public class Main {
  static final BufferedReader IN = new BufferedReader(new InputStreamReader(System.in));
  static StringTokenizer tokens = new StringTokenizer("");

  // 读取下一个以空白分隔的内容。
  static String next() throws IOException {
    while (!tokens.hasMoreTokens()) {
      String line = IN.readLine();
      if (line == null) return null;
      tokens = new StringTokenizer(line);
    }
    return tokens.nextToken();
  }

  static int nextInt() throws IOException {
    return Integer.parseInt(next());
  }

  static long nextLong() throws IOException {
    return Long.parseLong(next());
  }

  public static void main(String[] args) throws IOException {
    // 示例：读取 n 个整数。
    // int n = nextInt();
    // int[] values = new int[n];
    // for (int i = 0; i < n; i++) values[i] = nextInt();

    // 示例：逐行读取地图或字符串。
    // int rows = nextInt();
    // String[] grid = new String[rows];
    // for (int i = 0; i < rows; i++) grid[i] = next();

    // 在这里完成计算，并输出结果。
    // System.out.println(1);
  }
}
`,
  javascript: "const text = require('fs').readFileSync(0, 'utf8')\n",
  typescript: "import { readFileSync } from 'fs'\n\nconst text = readFileSync(0, 'utf8')\n",
  go: 'package main\n\nfunc main() {\n  \n}\n',
  rust: 'fn main() {\n  \n}\n',
  csharp: 'using System;\n\nclass MainClass {\n  static void Main() {\n    \n  }\n}\n',
  kotlin: 'fun main() {\n  \n}\n',
  swift: 'import Foundation\n\n',
  php: '<?php\n$text = stream_get_contents(STDIN);\n',
  ruby: 'text = STDIN.read\n',
  lua: "local text = io.read('a')\n",
  perl: 'use strict;\nuse warnings;\n\nmy $text = do { local $/; <STDIN> };\n',
  r: "lines <- readLines(file('stdin'))\n",
  bash: 'text=$(cat)\n',
}

export const languageById = Object.fromEntries(languages.map((language) => [language.id, language]))
