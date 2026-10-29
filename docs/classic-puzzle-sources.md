# 經典換個玩：來源與表達邊界

本欄選用已公開流傳的謎題機制，重新撰寫說明、分步教學與互動程式。來源連結用於記錄更早的形式；未搬用他站的題面、解答、插畫、程式碼或成套關卡。

四張遊戲卡的圖示（`assets/games/fox.svg`、`river.svg`、`hanoi.svg`、`queens.svg`）是本站手寫的 SVG，沿用「數字不打烊」貼紙圖示的線寬與色票，取代原先會隨作業系統變樣的 emoji。遊戲內的棋子與示範畫面仍使用系統 emoji 與文字符號。

| Qidolab 遊戲 | 更早的形式與查證 | 本站改編 |
| --- | --- | --- |
| 狐狸今晚去哪裡？ | [Rustan Leino 的謎題集](https://leino.science/puzzles/) 收錄五個洞、每夜移往鄰洞的「Finding a hermit」，並記載 Claude Marché 轉述。另有 2009 年的 [Fox in a Hole](https://gurmeet.net/puzzles/fox-in-a-hole/) 版本。 | 用預先排定的搜查序列作遊戲，增加四洞與六洞變化；窮舉全部可能路線，失敗時給出一條具體逃跑路線。 |
| 一條船，三位乘客 | [聖安德魯斯大學 MacTutor 對 Alcuin 謎題的整理](https://mathshistory.st-andrews.ac.uk/HistTopics/Alcuin_book/) 記錄狼、羊與菜的過河題。 | 自行實作狀態轉移與不安全組合檢查。 |
| 一層一層搬 | [ETH Zurich 圖書館](https://library.ethz.ch/en/collections-and-archives/platforms/virtual-exhibitions/Its-all-math-and-games/tower-of-hanoi.html) 記錄 Lucas 於 1883 年創作河內塔。 | 三至五盤的互動版本，畫面與文字另製。 |
| 皇后別碰面 | [Václav Chvátal 的八皇后歷史整理](https://users.encs.concordia.ca/~chvatal/8queens.html) 記錄 Max Bezzel 1848 年提出的問題。 | 四、六、八格棋盤，逐行選擇與即時衝突顯示。 |

[美國著作權局的說明](https://www.copyright.gov/help/faq/faq-protect.html) 將構想、系統、操作方法與具體文字、美術等表達區分。這提供了改編抽象機制的依據，但不是任何地區的完整法律結論，也不保證每個題名、商標或素材不存在其他權利。上線前應保留這些來源紀錄；如收到具體權利主張，逐項覆核。
