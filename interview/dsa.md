# DSA practice

One set per checkpoint, about five problems on one pattern, in an order where each pattern builds on the previous ones. Do the set any time during its checkpoint; the review asks how it went.

## How to practice

- **Timebox:** 25 minutes for medium problems, 35 for hard ones. If you're stuck at the limit, read one hint or the approach (not the code), then solve it yourself the next day.
- **Talk out loud,** as in an interview: restate the problem, give a brute-force idea and its complexity, then improve it.
- **Write the complexity** (time and space) before running your code, and test edge cases yourself (empty input, one element, duplicates, negative numbers).
- **Log it** in the DSA log in [PROGRESS.md](../PROGRESS.md#dsa-log): the pattern, what you solved alone, what needed a hint.
- **Re-solve** anything that needed a hint a week later, from scratch.

Solve in TypeScript, the language you'll use on the job, or in whichever language you'll interview in.

**Mixed timed sets** (from Set 20, just before Gate G1) mix patterns the way real interviews do, so you have to recognize the pattern yourself. Do them in interview conditions: two problems per 45-minute session, out loud, no hints, then review what slowed you down.

## Set 1: Arrays and hashing

Use a hash map or set to turn repeated scans into O(1) lookups.

- [Two Sum](https://leetcode.com/problems/two-sum/)
- [Valid Anagram](https://leetcode.com/problems/valid-anagram/)
- [Group Anagrams](https://leetcode.com/problems/group-anagrams/)
- [Top K Frequent Elements](https://leetcode.com/problems/top-k-frequent-elements/)
- [Product of Array Except Self](https://leetcode.com/problems/product-of-array-except-self/)

## Set 2: Two pointers

Two indexes moving toward each other (or in the same direction) over sorted or structured data.

- [Valid Palindrome](https://leetcode.com/problems/valid-palindrome/)
- [Two Sum II - Input Array Is Sorted](https://leetcode.com/problems/two-sum-ii-input-array-is-sorted/)
- [3Sum](https://leetcode.com/problems/3sum/)
- [Container With Most Water](https://leetcode.com/problems/container-with-most-water/)
- [Trapping Rain Water](https://leetcode.com/problems/trapping-rain-water/)

## Set 3: Sliding window

A window that grows and shrinks over a sequence. The same idea as the rate limiters in 1.9.

- [Best Time to Buy and Sell Stock](https://leetcode.com/problems/best-time-to-buy-and-sell-stock/)
- [Longest Substring Without Repeating Characters](https://leetcode.com/problems/longest-substring-without-repeating-characters/)
- [Longest Repeating Character Replacement](https://leetcode.com/problems/longest-repeating-character-replacement/)
- [Permutation in String](https://leetcode.com/problems/permutation-in-string/)
- [Minimum Window Substring](https://leetcode.com/problems/minimum-window-substring/)

## Set 4: Stack

Last in, first out: matching pairs, "next greater" questions, and evaluation order.

- [Valid Parentheses](https://leetcode.com/problems/valid-parentheses/)
- [Min Stack](https://leetcode.com/problems/min-stack/)
- [Evaluate Reverse Polish Notation](https://leetcode.com/problems/evaluate-reverse-polish-notation/)
- [Daily Temperatures](https://leetcode.com/problems/daily-temperatures/)
- [Largest Rectangle in Histogram](https://leetcode.com/problems/largest-rectangle-in-histogram/)

## Set 5: Binary search

Halve the search space each step, on arrays and on answers ("the smallest speed that works").

- [Binary Search](https://leetcode.com/problems/binary-search/)
- [Search a 2D Matrix](https://leetcode.com/problems/search-a-2d-matrix/)
- [Koko Eating Bananas](https://leetcode.com/problems/koko-eating-bananas/)
- [Find Minimum in Rotated Sorted Array](https://leetcode.com/problems/find-minimum-in-rotated-sorted-array/)
- [Time Based Key-Value Store](https://leetcode.com/problems/time-based-key-value-store/)

## Set 6: Linked lists

Pointer manipulation, fast and slow pointers, and the LRU cache every backend interview loves.

- [Reverse Linked List](https://leetcode.com/problems/reverse-linked-list/)
- [Merge Two Sorted Lists](https://leetcode.com/problems/merge-two-sorted-lists/)
- [Linked List Cycle](https://leetcode.com/problems/linked-list-cycle/)
- [Reorder List](https://leetcode.com/problems/reorder-list/)
- [LRU Cache](https://leetcode.com/problems/lru-cache/)

## Set 7: Trees

Recursion, depth-first and breadth-first traversal, and binary search tree properties.

- [Invert Binary Tree](https://leetcode.com/problems/invert-binary-tree/)
- [Maximum Depth of Binary Tree](https://leetcode.com/problems/maximum-depth-of-binary-tree/)
- [Binary Tree Level Order Traversal](https://leetcode.com/problems/binary-tree-level-order-traversal/)
- [Validate Binary Search Tree](https://leetcode.com/problems/validate-binary-search-tree/)
- [Lowest Common Ancestor of a Binary Search Tree](https://leetcode.com/problems/lowest-common-ancestor-of-a-binary-search-tree/)

## Set 8: Tries

Prefix trees for autocomplete, dictionaries and word search.

- [Implement Trie (Prefix Tree)](https://leetcode.com/problems/implement-trie-prefix-tree/)
- [Design Add and Search Words Data Structure](https://leetcode.com/problems/design-add-and-search-words-data-structure/)
- [Replace Words](https://leetcode.com/problems/replace-words/)
- [Search Suggestions System](https://leetcode.com/problems/search-suggestions-system/)
- [Word Search II](https://leetcode.com/problems/word-search-ii/)

## Set 9: Heaps and priority queues

Keep the top K, merge sorted streams, and schedule by priority, as job queues do.

- [Kth Largest Element in a Stream](https://leetcode.com/problems/kth-largest-element-in-a-stream/)
- [Last Stone Weight](https://leetcode.com/problems/last-stone-weight/)
- [K Closest Points to Origin](https://leetcode.com/problems/k-closest-points-to-origin/)
- [Task Scheduler](https://leetcode.com/problems/task-scheduler/)
- [Find Median from Data Stream](https://leetcode.com/problems/find-median-from-data-stream/)

## Set 10: Backtracking

Build candidates step by step and undo choices that can't lead to a solution.

- [Subsets](https://leetcode.com/problems/subsets/)
- [Combination Sum](https://leetcode.com/problems/combination-sum/)
- [Permutations](https://leetcode.com/problems/permutations/)
- [Word Search](https://leetcode.com/problems/word-search/)
- [N-Queens](https://leetcode.com/problems/n-queens/)

## Set 11: Graphs

Grids and adjacency lists, BFS and DFS, topological sort (job dependencies), and shortest paths.

- [Number of Islands](https://leetcode.com/problems/number-of-islands/)
- [Clone Graph](https://leetcode.com/problems/clone-graph/)
- [Rotting Oranges](https://leetcode.com/problems/rotting-oranges/)
- [Course Schedule](https://leetcode.com/problems/course-schedule/)
- [Network Delay Time](https://leetcode.com/problems/network-delay-time/)

## Set 12: Intervals and greedy

Sort by start or end, then make the locally best choice: the same reasoning as billing periods and bookings.

- [Merge Intervals](https://leetcode.com/problems/merge-intervals/)
- [Insert Interval](https://leetcode.com/problems/insert-interval/)
- [Non-overlapping Intervals](https://leetcode.com/problems/non-overlapping-intervals/)
- [Minimum Number of Arrows to Burst Balloons](https://leetcode.com/problems/minimum-number-of-arrows-to-burst-balloons/)
- [Jump Game](https://leetcode.com/problems/jump-game/)

## Set 13: Dynamic programming 1D

Define the subproblem, write the recurrence, then decide between memoization and a table.

- [Climbing Stairs](https://leetcode.com/problems/climbing-stairs/)
- [House Robber](https://leetcode.com/problems/house-robber/)
- [Coin Change](https://leetcode.com/problems/coin-change/)
- [Longest Increasing Subsequence](https://leetcode.com/problems/longest-increasing-subsequence/)
- [Word Break](https://leetcode.com/problems/word-break/)

## Set 14: Dynamic programming 2D

Two indexes define the subproblem: positions in two strings, or a cell in a grid.

- [Unique Paths](https://leetcode.com/problems/unique-paths/)
- [Longest Common Subsequence](https://leetcode.com/problems/longest-common-subsequence/)
- [Coin Change II](https://leetcode.com/problems/coin-change-ii/)
- [Edit Distance](https://leetcode.com/problems/edit-distance/)
- [Longest Increasing Path in a Matrix](https://leetcode.com/problems/longest-increasing-path-in-a-matrix/)

## Set 15: Shortest paths

Weighted graphs: BFS when every edge costs the same, Dijkstra when costs differ, Bellman-Ford when the number of hops is limited. Routing on a network is the same problem.

- [Shortest Path in Binary Matrix](https://leetcode.com/problems/shortest-path-in-binary-matrix/)
- [Path With Minimum Effort](https://leetcode.com/problems/path-with-minimum-effort/)
- [Path with Maximum Probability](https://leetcode.com/problems/path-with-maximum-probability/)
- [Cheapest Flights Within K Stops](https://leetcode.com/problems/cheapest-flights-within-k-stops/)
- [Swim in Rising Water](https://leetcode.com/problems/swim-in-rising-water/)

## Set 16: Topological sort

Order work by its dependencies, the way build stages and package installs are ordered. Know both Kahn's algorithm (in-degrees and a queue) and the DFS version, and how each detects a cycle.

- [Course Schedule II](https://leetcode.com/problems/course-schedule-ii/)
- [Find All Possible Recipes from Given Supplies](https://leetcode.com/problems/find-all-possible-recipes-from-given-supplies/)
- [Minimum Height Trees](https://leetcode.com/problems/minimum-height-trees/)
- [Parallel Courses III](https://leetcode.com/problems/parallel-courses-iii/)
- [Sort Items by Groups Respecting Dependencies](https://leetcode.com/problems/sort-items-by-groups-respecting-dependencies/)

## Set 17: Monotonic stack and deque

Keep a stack or deque in sorted order so each element enters and leaves once. Sliding Window Maximum is the windowed counting you did for rate limits, with a deque instead of a sorted set.

- [Next Greater Element II](https://leetcode.com/problems/next-greater-element-ii/)
- [Online Stock Span](https://leetcode.com/problems/online-stock-span/)
- [Sliding Window Maximum](https://leetcode.com/problems/sliding-window-maximum/)
- [Sum of Subarray Minimums](https://leetcode.com/problems/sum-of-subarray-minimums/)
- [Shortest Subarray with Sum at Least K](https://leetcode.com/problems/shortest-subarray-with-sum-at-least-k/)

## Set 18: Union-find

Disjoint sets with path compression and union by rank: near-constant-time "are these connected?" as edges arrive.

- [Number of Provinces](https://leetcode.com/problems/number-of-provinces/)
- [Redundant Connection](https://leetcode.com/problems/redundant-connection/)
- [Accounts Merge](https://leetcode.com/problems/accounts-merge/)
- [Satisfiability of Equality Equations](https://leetcode.com/problems/satisfiability-of-equality-equations/)
- [Most Stones Removed with Same Row or Column](https://leetcode.com/problems/most-stones-removed-with-same-row-or-column/)

## Set 19: Prefix sums

Precompute running totals so any range sum costs O(1), and combine them with a hash map to count subarrays. Metrics over time windows use the same idea.

- [Range Sum Query 2D - Immutable](https://leetcode.com/problems/range-sum-query-2d-immutable/)
- [Subarray Sum Equals K](https://leetcode.com/problems/subarray-sum-equals-k/)
- [Continuous Subarray Sum](https://leetcode.com/problems/continuous-subarray-sum/)
- [Contiguous Array](https://leetcode.com/problems/contiguous-array/)
- [Product of the Last K Numbers](https://leetcode.com/problems/product-of-the-last-k-numbers/)

## Set 20: Mixed timed set A

The first set in interview conditions, just before Gate G1. Patterns from Sets 1–13.

- [Longest Consecutive Sequence](https://leetcode.com/problems/longest-consecutive-sequence/)
- [Search in Rotated Sorted Array](https://leetcode.com/problems/search-in-rotated-sorted-array/)
- [Kth Smallest Element in a BST](https://leetcode.com/problems/kth-smallest-element-in-a-bst/)
- [Decode Ways](https://leetcode.com/problems/decode-ways/)
- [Merge k Sorted Lists](https://leetcode.com/problems/merge-k-sorted-lists/)

## Set 21: Bit manipulation

Masks, shifts and XOR. Subnet masks and CIDR blocks (checkpoint 3.1) are the same arithmetic.

- [Single Number](https://leetcode.com/problems/single-number/)
- [Number of 1 Bits](https://leetcode.com/problems/number-of-1-bits/)
- [Counting Bits](https://leetcode.com/problems/counting-bits/)
- [Missing Number](https://leetcode.com/problems/missing-number/)
- [Sum of Two Integers](https://leetcode.com/problems/sum-of-two-integers/)

## Set 22: Trees 2

Harder recursion: return more than one value up the tree, build a tree from traversals, and serialize it.

- [Diameter of Binary Tree](https://leetcode.com/problems/diameter-of-binary-tree/)
- [Binary Tree Right Side View](https://leetcode.com/problems/binary-tree-right-side-view/)
- [Construct Binary Tree from Preorder and Inorder Traversal](https://leetcode.com/problems/construct-binary-tree-from-preorder-and-inorder-traversal/)
- [Binary Tree Maximum Path Sum](https://leetcode.com/problems/binary-tree-maximum-path-sum/)
- [Serialize and Deserialize Binary Tree](https://leetcode.com/problems/serialize-and-deserialize-binary-tree/)

## Set 23: Mixed timed set B

- [Valid Sudoku](https://leetcode.com/problems/valid-sudoku/)
- [Generate Parentheses](https://leetcode.com/problems/generate-parentheses/)
- [Remove Nth Node From End of List](https://leetcode.com/problems/remove-nth-node-from-end-of-list/)
- [Palindromic Substrings](https://leetcode.com/problems/palindromic-substrings/)
- [Gas Station](https://leetcode.com/problems/gas-station/)

## Set 24: Greedy 2

Prove the local choice is safe (an exchange argument), then make it. Interviewers ask for the proof, not just the code.

- [Maximum Subarray](https://leetcode.com/problems/maximum-subarray/)
- [Jump Game II](https://leetcode.com/problems/jump-game-ii/)
- [Hand of Straights](https://leetcode.com/problems/hand-of-straights/)
- [Partition Labels](https://leetcode.com/problems/partition-labels/)
- [Valid Parenthesis String](https://leetcode.com/problems/valid-parenthesis-string/)

## Set 25: Math and geometry

Matrix manipulation in place, fast exponentiation, and arithmetic on numbers too big for one variable.

- [Rotate Image](https://leetcode.com/problems/rotate-image/)
- [Spiral Matrix](https://leetcode.com/problems/spiral-matrix/)
- [Set Matrix Zeroes](https://leetcode.com/problems/set-matrix-zeroes/)
- [Pow(x, n)](https://leetcode.com/problems/powx-n/)
- [Multiply Strings](https://leetcode.com/problems/multiply-strings/)

## Set 26: Mixed timed set C

- [Copy List with Random Pointer](https://leetcode.com/problems/copy-list-with-random-pointer/)
- [Pacific Atlantic Water Flow](https://leetcode.com/problems/pacific-atlantic-water-flow/)
- [Longest Palindromic Substring](https://leetcode.com/problems/longest-palindromic-substring/)
- [Car Fleet](https://leetcode.com/problems/car-fleet/)
- [Median of Two Sorted Arrays](https://leetcode.com/problems/median-of-two-sorted-arrays/)

## Set 27: Design problems 1

Choose the data structures that give every operation its target complexity, the same reasoning as a system design data model.

- [Insert Delete GetRandom O(1)](https://leetcode.com/problems/insert-delete-getrandom-o1/)
- [Design Underground System](https://leetcode.com/problems/design-underground-system/)
- [Snapshot Array](https://leetcode.com/problems/snapshot-array/)
- [Design Twitter](https://leetcode.com/problems/design-twitter/)
- [LFU Cache](https://leetcode.com/problems/lfu-cache/)

## Set 28: Mixed timed set D

- [Add Two Numbers](https://leetcode.com/problems/add-two-numbers/)
- [Subsets II](https://leetcode.com/problems/subsets-ii/)
- [Max Area of Island](https://leetcode.com/problems/max-area-of-island/)
- [House Robber II](https://leetcode.com/problems/house-robber-ii/)
- [Word Ladder](https://leetcode.com/problems/word-ladder/)

## Set 29: Intervals 2

Bookings and reservations: overlap checks, sweep lines, and counting how many holds are active at once.

- [My Calendar I](https://leetcode.com/problems/my-calendar-i/)
- [Interval List Intersections](https://leetcode.com/problems/interval-list-intersections/)
- [Car Pooling](https://leetcode.com/problems/car-pooling/)
- [My Calendar II](https://leetcode.com/problems/my-calendar-ii/)
- [Minimum Interval to Include Each Query](https://leetcode.com/problems/minimum-interval-to-include-each-query/)

## Set 30: Simulation with queues and heaps

Workers take tasks from queues in a defined order, the same model as message consumers with prefetch.

- [Number of Recent Calls](https://leetcode.com/problems/number-of-recent-calls/)
- [Design Circular Queue](https://leetcode.com/problems/design-circular-queue/)
- [Process Tasks Using Servers](https://leetcode.com/problems/process-tasks-using-servers/)
- [Single-Threaded CPU](https://leetcode.com/problems/single-threaded-cpu/)
- [Maximum Number of Events That Can Be Attended](https://leetcode.com/problems/maximum-number-of-events-that-can-be-attended/)

## Set 31: Mixed timed set E

- [Find the Duplicate Number](https://leetcode.com/problems/find-the-duplicate-number/)
- [Count Good Nodes in Binary Tree](https://leetcode.com/problems/count-good-nodes-in-binary-tree/)
- [Combination Sum II](https://leetcode.com/problems/combination-sum-ii/)
- [Surrounded Regions](https://leetcode.com/problems/surrounded-regions/)
- [Partition Equal Subset Sum](https://leetcode.com/problems/partition-equal-subset-sum/)

## Set 32: State machines and parsing

Read input one character at a time and track explicit states, the same discipline as an order state machine.

- [String to Integer (atoi)](https://leetcode.com/problems/string-to-integer-atoi/)
- [Decode String](https://leetcode.com/problems/decode-string/)
- [Basic Calculator II](https://leetcode.com/problems/basic-calculator-ii/)
- [Basic Calculator](https://leetcode.com/problems/basic-calculator/)
- [Valid Number](https://leetcode.com/problems/valid-number/)

## Set 33: Design problems 2

Expiry, versions and counts: the same concerns as caches, sessions and locks.

- [Design HashMap](https://leetcode.com/problems/design-hashmap/)
- [Design Browser History](https://leetcode.com/problems/design-browser-history/)
- [Design Authentication Manager](https://leetcode.com/problems/design-authentication-manager/)
- [Stock Price Fluctuation](https://leetcode.com/problems/stock-price-fluctuation/)
- [All O\`one Data Structure](https://leetcode.com/problems/all-oone-data-structure/)

## Set 34: Mixed timed set F

- [Reverse Nodes in k-Group](https://leetcode.com/problems/reverse-nodes-in-k-group/)
- [Subtree of Another Tree](https://leetcode.com/problems/subtree-of-another-tree/)
- [Letter Combinations of a Phone Number](https://leetcode.com/problems/letter-combinations-of-a-phone-number/)
- [Reconstruct Itinerary](https://leetcode.com/problems/reconstruct-itinerary/)
- [Maximum Product Subarray](https://leetcode.com/problems/maximum-product-subarray/)

## Set 35: Advanced graphs

Bipartite checks, minimum spanning trees (Prim and Kruskal), weighted queries, and bridges (Tarjan): the edges whose failure splits a network.

- [Is Graph Bipartite?](https://leetcode.com/problems/is-graph-bipartite/)
- [Number of Operations to Make Network Connected](https://leetcode.com/problems/number-of-operations-to-make-network-connected/)
- [Evaluate Division](https://leetcode.com/problems/evaluate-division/)
- [Min Cost to Connect All Points](https://leetcode.com/problems/min-cost-to-connect-all-points/)
- [Critical Connections in a Network](https://leetcode.com/problems/critical-connections-in-a-network/)

## Set 36: Strings and validation

Parse untrusted input exactly, with the same care as the path and URL validation in checkpoint 5.2.

- [Longest Common Prefix](https://leetcode.com/problems/longest-common-prefix/)
- [Find the Index of the First Occurrence in a String](https://leetcode.com/problems/find-the-index-of-the-first-occurrence-in-a-string/)
- [Simplify Path](https://leetcode.com/problems/simplify-path/)
- [Validate IP Address](https://leetcode.com/problems/validate-ip-address/)
- [Repeated DNA Sequences](https://leetcode.com/problems/repeated-dna-sequences/)

## Set 37: Mixed timed set G

- [Balanced Binary Tree](https://leetcode.com/problems/balanced-binary-tree/)
- [Kth Largest Element in an Array](https://leetcode.com/problems/kth-largest-element-in-an-array/)
- [Palindrome Partitioning](https://leetcode.com/problems/palindrome-partitioning/)
- [Merge Triplets to Form Target Triplet](https://leetcode.com/problems/merge-triplets-to-form-target-triplet/)
- [Regular Expression Matching](https://leetcode.com/problems/regular-expression-matching/)

## Set 38: Binary search on the answer

Search for the smallest capacity that still meets a target. Capacity planning in checkpoint 5.4 asks the same question of real systems.

- [Find Peak Element](https://leetcode.com/problems/find-peak-element/)
- [Capacity To Ship Packages Within D Days](https://leetcode.com/problems/capacity-to-ship-packages-within-d-days/)
- [Minimum Number of Days to Make m Bouquets](https://leetcode.com/problems/minimum-number-of-days-to-make-m-bouquets/)
- [Magnetic Force Between Two Balls](https://leetcode.com/problems/magnetic-force-between-two-balls/)
- [Split Array Largest Sum](https://leetcode.com/problems/split-array-largest-sum/)

## Set 39: Mixed timed set H

- [Happy Number](https://leetcode.com/problems/happy-number/)
- [Reverse Integer](https://leetcode.com/problems/reverse-integer/)
- [Detect Squares](https://leetcode.com/problems/detect-squares/)
- [Best Time to Buy and Sell Stock with Cooldown](https://leetcode.com/problems/best-time-to-buy-and-sell-stock-with-cooldown/)
- [Longest Valid Parentheses](https://leetcode.com/problems/longest-valid-parentheses/)

## Set 40: Dynamic programming 3

Knapsack variants, two-string DP and interval DP, where the subproblem is a range.

- [Longest Palindromic Subsequence](https://leetcode.com/problems/longest-palindromic-subsequence/)
- [Target Sum](https://leetcode.com/problems/target-sum/)
- [Interleaving String](https://leetcode.com/problems/interleaving-string/)
- [Distinct Subsequences](https://leetcode.com/problems/distinct-subsequences/)
- [Burst Balloons](https://leetcode.com/problems/burst-balloons/)

## Set 41: Heaps 2

Top K by a score, greedy scheduling with a heap, and merging K sorted streams.

- [Top K Frequent Words](https://leetcode.com/problems/top-k-frequent-words/)
- [Reorganize String](https://leetcode.com/problems/reorganize-string/)
- [Find K Pairs with Smallest Sums](https://leetcode.com/problems/find-k-pairs-with-smallest-sums/)
- [IPO](https://leetcode.com/problems/ipo/)
- [Smallest Range Covering Elements from K Lists](https://leetcode.com/problems/smallest-range-covering-elements-from-k-lists/)

## Set 42: Tries and string search 2

Prefix structures over large vocabularies, and searching text as it streams in.

- [Longest Word in Dictionary](https://leetcode.com/problems/longest-word-in-dictionary/)
- [Map Sum Pairs](https://leetcode.com/problems/map-sum-pairs/)
- [Word Break II](https://leetcode.com/problems/word-break-ii/)
- [Stream of Characters](https://leetcode.com/problems/stream-of-characters/)
- [Palindrome Pairs](https://leetcode.com/problems/palindrome-pairs/)

## Set 43: Ranking and nearest neighbors

Return the best K items by a score, which is the core of retrieval in RAG.

- [Sort Characters By Frequency](https://leetcode.com/problems/sort-characters-by-frequency/)
- [Find K Closest Elements](https://leetcode.com/problems/find-k-closest-elements/)
- [Kth Smallest Element in a Sorted Matrix](https://leetcode.com/problems/kth-smallest-element-in-a-sorted-matrix/)
- [K-th Smallest Prime Fraction](https://leetcode.com/problems/k-th-smallest-prime-fraction/)
- [Find K-th Smallest Pair Distance](https://leetcode.com/problems/find-k-th-smallest-pair-distance/)

## Set 44: Mixed timed set I

- [Majority Element](https://leetcode.com/problems/majority-element/)
- [Minimum Size Subarray Sum](https://leetcode.com/problems/minimum-size-subarray-sum/)
- [01 Matrix](https://leetcode.com/problems/01-matrix/)
- [Rotate Array](https://leetcode.com/problems/rotate-array/)
- [Trapping Rain Water II](https://leetcode.com/problems/trapping-rain-water-ii/)

## Set 45: Graph search 2

Search over states instead of nodes, the way an agent plans steps toward a goal.

- [Jump Game III](https://leetcode.com/problems/jump-game-iii/)
- [Open the Lock](https://leetcode.com/problems/open-the-lock/)
- [Minimum Genetic Mutation](https://leetcode.com/problems/minimum-genetic-mutation/)
- [Bus Routes](https://leetcode.com/problems/bus-routes/)
- [Sliding Puzzle](https://leetcode.com/problems/sliding-puzzle/)

## Set 46: Mixed timed set J

- [Intersection of Two Linked Lists](https://leetcode.com/problems/intersection-of-two-linked-lists/)
- [Lowest Common Ancestor of a Binary Tree](https://leetcode.com/problems/lowest-common-ancestor-of-a-binary-tree/)
- [Sort Colors](https://leetcode.com/problems/sort-colors/)
- [Maximal Square](https://leetcode.com/problems/maximal-square/)
- [First Missing Positive](https://leetcode.com/problems/first-missing-positive/)

## Set 47: Mixed timed set K

- [Valid Palindrome II](https://leetcode.com/problems/valid-palindrome-ii/)
- [Subarray Product Less Than K](https://leetcode.com/problems/subarray-product-less-than-k/)
- [Binary Tree Zigzag Level Order Traversal](https://leetcode.com/problems/binary-tree-zigzag-level-order-traversal/)
- [Unique Paths II](https://leetcode.com/problems/unique-paths-ii/)
- [Sliding Window Median](https://leetcode.com/problems/sliding-window-median/)

## Set 48: Simulation

Step a system through its states exactly, as a ride moves through its lifecycle.

- [Robot Bounded In Circle](https://leetcode.com/problems/robot-bounded-in-circle/)
- [Asteroid Collision](https://leetcode.com/problems/asteroid-collision/)
- [Game of Life](https://leetcode.com/problems/game-of-life/)
- [Dota2 Senate](https://leetcode.com/problems/dota2-senate/)
- [Exam Room](https://leetcode.com/problems/exam-room/)

## Set 49: Geometry and spatial queries

Distances, overlaps and points in regions: the questions a matching engine asks.

- [Minimum Time Visiting All Points](https://leetcode.com/problems/minimum-time-visiting-all-points/)
- [Rectangle Overlap](https://leetcode.com/problems/rectangle-overlap/)
- [Queries on Number of Points Inside a Circle](https://leetcode.com/problems/queries-on-number-of-points-inside-a-circle/)
- [Minimum Area Rectangle](https://leetcode.com/problems/minimum-area-rectangle/)
- [Max Points on a Line](https://leetcode.com/problems/max-points-on-a-line/)

## Set 50: Design problems 3

Several indexes over the same data, kept consistent on every update.

- [Seat Reservation Manager](https://leetcode.com/problems/seat-reservation-manager/)
- [Design a Number Container System](https://leetcode.com/problems/design-a-number-container-system/)
- [Design a Food Rating System](https://leetcode.com/problems/design-a-food-rating-system/)
- [Design Memory Allocator](https://leetcode.com/problems/design-memory-allocator/)
- [Design Movie Rental System](https://leetcode.com/problems/design-movie-rental-system/)

## Set 51: Scheduling

Decide which jobs run when, under deadlines and limited capacity.

- [Meeting Rooms III](https://leetcode.com/problems/meeting-rooms-iii/)
- [Maximum Profit in Job Scheduling](https://leetcode.com/problems/maximum-profit-in-job-scheduling/)
- [Course Schedule III](https://leetcode.com/problems/course-schedule-iii/)
- [Minimum Number of Refueling Stops](https://leetcode.com/problems/minimum-number-of-refueling-stops/)
- [Maximum Number of Events That Can Be Attended II](https://leetcode.com/problems/maximum-number-of-events-that-can-be-attended-ii/)

## Set 52: Mixed timed set L

The last set. Do it as a full mock coding round.

- [Find All Anagrams in a String](https://leetcode.com/problems/find-all-anagrams-in-a-string/)
- [Fruit Into Baskets](https://leetcode.com/problems/fruit-into-baskets/)
- [Path Sum III](https://leetcode.com/problems/path-sum-iii/)
- [Minimum Falling Path Sum](https://leetcode.com/problems/minimum-falling-path-sum/)
- [Binary Tree Cameras](https://leetcode.com/problems/binary-tree-cameras/)
