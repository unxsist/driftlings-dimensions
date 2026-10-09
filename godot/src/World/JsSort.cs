using System;
using System.Collections.Generic;

namespace Driftlings.World;

/**
 * JavaScript's `Array.prototype.sort` as Chrome's V8 runs it (third_party/v8/builtins/array-sort.tq:
 * TimSort, after CPython's listsort), comparison for comparison. The web build shuffles some of
 * its placements with `list.sort(() => rnd() - 0.5)`: which order comes out, and how many random
 * numbers the shuffle draws, depend on exactly which comparisons the sort makes, so placements
 * port faithfully only through the same algorithm.
 */
public static class JsSort
{
	/** The V8 sort of `list` in place by `compare` (negative: a before b). */
	public static void Sort<T>(List<T> list, Func<T, T, double> compare)
	{
		var a = list.ToArray();
		new State<T>(a, compare).Run();
		for (var i = 0; i < a.Length; i++) list[i] = a[i];
	}

	/** A shuffle as the web writes it: `list.sort(() => rnd() - 0.5)`. */
	public static void Shuffle<T>(List<T> list, Func<double> rnd) => Sort(list, (_, _) => rnd() - 0.5);

	sealed class State<T>(T[] work, Func<T, T, double> compare)
	{
		const int MinGallopWins = 7, ShortLength = 7;
		readonly T[] _w = work;
		readonly Func<T, T, double> _cmp = compare;
		int _minGallop = MinGallopWins;
		readonly List<int> _base = [], _len = [];

		double Cmp(T x, T y)
		{
			var r = _cmp(x, y);
			return double.IsNaN(r) ? 0 : r;
		}

		public void Run()
		{
			var length = _w.Length;
			if (length < 2) return;
			// (Short arrays: a plain binary insertion sort, no runs.)
			if (length <= ShortLength)
			{
				BinaryInsertionSort(0, 0, length);
				return;
			}
			var remaining = length;
			var low = 0;
			var minRun = MinRunLength(remaining);
			while (remaining != 0)
			{
				var run = CountAndMakeRun(low, low + remaining);
				if (run < minRun)
				{
					var forced = Math.Min(minRun, remaining);
					BinaryInsertionSort(low, low + run, low + forced);
					run = forced;
				}
				_base.Add(low);
				_len.Add(run);
				MergeCollapse();
				low += run;
				remaining -= run;
			}
			MergeForceCollapse();
		}

		static int MinRunLength(int n)
		{
			var r = 0;
			while (n >= 64)
			{
				r |= n & 1;
				n >>= 1;
			}
			return n + r;
		}

		int CountAndMakeRun(int lowArg, int high)
		{
			var low = lowArg + 1;
			if (low == high) return 1;
			var runLength = 2;
			var elementLow = _w[low];
			var order = Cmp(elementLow, _w[low - 1]);
			var descending = order < 0;
			var previous = elementLow;
			for (var idx = low + 1; idx < high; ++idx)
			{
				var current = _w[idx];
				order = Cmp(current, previous);
				if (descending ? order >= 0 : order < 0) break;
				previous = current;
				++runLength;
			}
			if (descending) Array.Reverse(_w, lowArg, runLength);
			return runLength;
		}

		void BinaryInsertionSort(int low, int startArg, int high)
		{
			var start = low == startArg ? startArg + 1 : startArg;
			for (; start < high; ++start)
			{
				int left = low, right = start;
				var pivot = _w[start];
				while (left < right)
				{
					var mid = left + ((right - left) >> 1);
					if (Cmp(pivot, _w[mid]) < 0) right = mid;
					else left = mid + 1;
				}
				for (var p = start; p > left; --p) _w[p] = _w[p - 1];
				_w[left] = pivot;
			}
		}

		bool RunInvariantEstablished(int n) => n < 2 || _len[n - 2] > _len[n - 1] + _len[n];

		void MergeCollapse()
		{
			while (_len.Count > 1)
			{
				var n = _len.Count - 2;
				if (!RunInvariantEstablished(n + 1) || !RunInvariantEstablished(n))
				{
					if (_len[n - 1] < _len[n + 1]) --n;
					MergeAt(n);
				}
				else if (_len[n] <= _len[n + 1]) MergeAt(n);
				else break;
			}
		}

		void MergeForceCollapse()
		{
			while (_len.Count > 1)
			{
				var n = _len.Count - 2;
				if (n > 0 && _len[n - 1] < _len[n + 1]) --n;
				MergeAt(n);
			}
		}

		void MergeAt(int i)
		{
			int baseA = _base[i], lengthA = _len[i], baseB = _base[i + 1], lengthB = _len[i + 1];
			_len[i] = lengthA + lengthB;
			_base.RemoveAt(i + 1);
			_len.RemoveAt(i + 1);
			var k = GallopRight(_w, _w[baseB], baseA, lengthA, 0);
			baseA += k;
			lengthA -= k;
			if (lengthA == 0) return;
			lengthB = GallopLeft(_w, _w[baseA + lengthA - 1], baseB, lengthB, lengthB - 1);
			if (lengthB == 0) return;
			if (lengthA <= lengthB) MergeLow(baseA, lengthA, baseB, lengthB);
			else MergeHigh(baseA, lengthA, baseB, lengthB);
		}

		int GallopLeft(T[] arr, T key, int b, int length, int hint)
		{
			int lastOfs = 0, offset = 1;
			if (Cmp(arr[b + hint], key) < 0)
			{
				var maxOfs = length - hint;
				while (offset < maxOfs)
				{
					if (Cmp(arr[b + hint + offset], key) >= 0) break;
					lastOfs = offset;
					offset = (offset << 1) + 1;
					if (offset <= 0) offset = maxOfs;
				}
				if (offset > maxOfs) offset = maxOfs;
				lastOfs += hint;
				offset += hint;
			}
			else
			{
				var maxOfs = hint + 1;
				while (offset < maxOfs)
				{
					if (Cmp(arr[b + hint - offset], key) < 0) break;
					lastOfs = offset;
					offset = (offset << 1) + 1;
					if (offset <= 0) offset = maxOfs;
				}
				if (offset > maxOfs) offset = maxOfs;
				var tmp = lastOfs;
				lastOfs = hint - offset;
				offset = hint - tmp;
			}
			lastOfs++;
			while (lastOfs < offset)
			{
				var m = lastOfs + ((offset - lastOfs) >> 1);
				if (Cmp(arr[b + m], key) < 0) lastOfs = m + 1;
				else offset = m;
			}
			return offset;
		}

		int GallopRight(T[] arr, T key, int b, int length, int hint)
		{
			int lastOfs = 0, offset = 1;
			if (Cmp(key, arr[b + hint]) < 0)
			{
				var maxOfs = hint + 1;
				while (offset < maxOfs)
				{
					if (Cmp(key, arr[b + hint - offset]) >= 0) break;
					lastOfs = offset;
					offset = (offset << 1) + 1;
					if (offset <= 0) offset = maxOfs;
				}
				if (offset > maxOfs) offset = maxOfs;
				var tmp = lastOfs;
				lastOfs = hint - offset;
				offset = hint - tmp;
			}
			else
			{
				var maxOfs = length - hint;
				while (offset < maxOfs)
				{
					if (Cmp(key, arr[b + hint + offset]) < 0) break;
					lastOfs = offset;
					offset = (offset << 1) + 1;
					if (offset <= 0) offset = maxOfs;
				}
				if (offset > maxOfs) offset = maxOfs;
				lastOfs += hint;
				offset += hint;
			}
			lastOfs++;
			while (lastOfs < offset)
			{
				var m = lastOfs + ((offset - lastOfs) >> 1);
				if (Cmp(key, arr[b + m]) < 0) offset = m;
				else lastOfs = m + 1;
			}
			return offset;
		}

		void MergeLow(int baseA, int lengthA, int baseB, int lengthB)
		{
			var temp = new T[lengthA];
			Array.Copy(_w, baseA, temp, 0, lengthA);
			int dest = baseA, cursorTemp = 0, cursorB = baseB;
			_w[dest++] = _w[cursorB++];
			if (--lengthB == 0) goto Succeed;
			if (lengthA == 1) goto CopyB;
			var minGallop = _minGallop;
			while (true)
			{
				int winsA = 0, winsB = 0;
				while (true)
				{
					if (Cmp(_w[cursorB], temp[cursorTemp]) < 0)
					{
						_w[dest++] = _w[cursorB++];
						++winsB;
						--lengthB;
						winsA = 0;
						if (lengthB == 0) goto Succeed;
						if (winsB >= minGallop) break;
					}
					else
					{
						_w[dest++] = temp[cursorTemp++];
						++winsA;
						--lengthA;
						winsB = 0;
						if (lengthA == 1) goto CopyB;
						if (winsA >= minGallop) break;
					}
				}
				++minGallop;
				var first = true;
				while (winsA >= MinGallopWins || winsB >= MinGallopWins || first)
				{
					first = false;
					minGallop = Math.Max(1, minGallop - 1);
					_minGallop = minGallop;
					winsA = GallopRight(temp, _w[cursorB], cursorTemp, lengthA, 0);
					if (winsA > 0)
					{
						Array.Copy(temp, cursorTemp, _w, dest, winsA);
						dest += winsA;
						cursorTemp += winsA;
						lengthA -= winsA;
						if (lengthA == 1) goto CopyB;
						if (lengthA == 0) goto Succeed;
					}
					_w[dest++] = _w[cursorB++];
					if (--lengthB == 0) goto Succeed;
					winsB = GallopLeft(_w, temp[cursorTemp], cursorB, lengthB, 0);
					if (winsB > 0)
					{
						Array.Copy(_w, cursorB, _w, dest, winsB);
						dest += winsB;
						cursorB += winsB;
						lengthB -= winsB;
						if (lengthB == 0) goto Succeed;
					}
					_w[dest++] = temp[cursorTemp++];
					if (--lengthA == 1) goto CopyB;
				}
				++minGallop;
				_minGallop = minGallop;
			}
		Succeed:
			if (lengthA > 0) Array.Copy(temp, cursorTemp, _w, dest, lengthA);
			return;
		CopyB:
			Array.Copy(_w, cursorB, _w, dest, lengthB);
			_w[dest + lengthB] = temp[cursorTemp];
		}

		void MergeHigh(int baseA, int lengthA, int baseB, int lengthB)
		{
			var temp = new T[lengthB];
			Array.Copy(_w, baseB, temp, 0, lengthB);
			int dest = baseB + lengthB - 1, cursorTemp = lengthB - 1, cursorA = baseA + lengthA - 1;
			_w[dest--] = _w[cursorA--];
			if (--lengthA == 0) goto Succeed;
			if (lengthB == 1) goto CopyA;
			var minGallop = _minGallop;
			while (true)
			{
				int winsA = 0, winsB = 0;
				while (true)
				{
					if (Cmp(temp[cursorTemp], _w[cursorA]) < 0)
					{
						_w[dest--] = _w[cursorA--];
						++winsA;
						--lengthA;
						winsB = 0;
						if (lengthA == 0) goto Succeed;
						if (winsA >= minGallop) break;
					}
					else
					{
						_w[dest--] = temp[cursorTemp--];
						++winsB;
						--lengthB;
						winsA = 0;
						if (lengthB == 1) goto CopyA;
						if (winsB >= minGallop) break;
					}
				}
				++minGallop;
				var first = true;
				while (winsA >= MinGallopWins || winsB >= MinGallopWins || first)
				{
					first = false;
					minGallop = Math.Max(1, minGallop - 1);
					_minGallop = minGallop;
					var k = GallopRight(_w, temp[cursorTemp], baseA, lengthA, lengthA - 1);
					winsA = lengthA - k;
					if (winsA > 0)
					{
						dest -= winsA;
						cursorA -= winsA;
						Array.Copy(_w, cursorA + 1, _w, dest + 1, winsA);
						lengthA -= winsA;
						if (lengthA == 0) goto Succeed;
					}
					_w[dest--] = temp[cursorTemp--];
					if (--lengthB == 1) goto CopyA;
					k = GallopLeft(temp, _w[cursorA], 0, lengthB, lengthB - 1);
					winsB = lengthB - k;
					if (winsB > 0)
					{
						dest -= winsB;
						cursorTemp -= winsB;
						Array.Copy(temp, cursorTemp + 1, _w, dest + 1, winsB);
						lengthB -= winsB;
						if (lengthB == 1) goto CopyA;
						if (lengthB == 0) goto Succeed;
					}
					_w[dest--] = _w[cursorA--];
					if (--lengthA == 0) goto Succeed;
				}
				++minGallop;
				_minGallop = minGallop;
			}
		Succeed:
			if (lengthB > 0) Array.Copy(temp, 0, _w, dest - (lengthB - 1), lengthB);
			return;
		CopyA:
			dest -= lengthA;
			cursorA -= lengthA;
			Array.Copy(_w, cursorA + 1, _w, dest + 1, lengthA);
			_w[dest] = temp[cursorTemp];
		}
	}
}
