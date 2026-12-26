import urllib.request
import re

url = 'https://docs.google.com/spreadsheets/d/1_6qNOVtiWlxLBb7XbXz6A8OKPxSl00cpGu2dLVmp-rU/edit'
req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
try:
    with urllib.request.urlopen(req) as resp:
        html = resp.read().decode('utf-8', errors='ignore')
        # Look for sheet names in JavaScript bootstrap
        matches = re.findall(r'(\d+),\"([^\"]+)\",\d+,\d+,\"[^\"]*\"', html)
        print('Matches:', matches[:20])
        # Also search for gid
        gids = re.findall(r'gid=(\d+)', html)
        print('GIDs:', set(gids))
        # Look for sheet titles
        titles = re.findall(r'\"name\":\s*\"([^\"]+)\"', html)
        print('Titles:', titles)
except Exception as e:
    print('Error:', e)
