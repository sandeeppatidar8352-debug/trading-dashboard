import os

files = ['sound.js', 'engine.js', 'portfolio.js', 'rules.js', 'chart.js', 'main.js']
directory = r"C:\Users\sande\.gemini\antigravity\scratch\trading-dashboard"

for filename in files:
    path = os.path.join(directory, filename)
    if not os.path.exists(path):
        print(f"File not found: {filename}")
        continue
        
    with open(path, "r", encoding="utf-8") as f:
        content = f.read()
        
    # Strip string literals to avoid counting brackets inside strings
    # Simple state machine to strip strings and comments
    clean_content = []
    in_string = False
    string_char = None
    in_line_comment = False
    in_block_comment = False
    
    i = 0
    while i < len(content):
        char = content[i]
        
        # Block comments
        if in_block_comment:
            if char == '*' and i + 1 < len(content) and content[i+1] == '/':
                in_block_comment = False
                i += 2
                continue
            i += 1
            continue
            
        # Line comments
        if in_line_comment:
            if char == '\n':
                in_line_comment = False
            i += 1
            continue
            
        # String literals
        if in_string:
            if char == '\\': # Skip escaped char
                i += 2
                continue
            if char == string_char:
                in_string = False
            i += 1
            continue
            
        # Check comment start
        if char == '/' and i + 1 < len(content):
            if content[i+1] == '/':
                in_line_comment = True
                i += 2
                continue
            elif content[i+1] == '*':
                in_block_comment = True
                i += 2
                continue
                
        # Check string start
        if char in ["'", '"', '`']:
            in_string = True
            string_char = char
            i += 1
            continue
            
        clean_content.append(char)
        i += 1
        
    cleaned = "".join(clean_content)
    
    # Bracket matching
    stack = []
    pairs = {')': '(', '}': '{', ']': '['}
    mismatch = False
    
    for idx, char in enumerate(cleaned):
        if char in ['(', '{', '[']:
            stack.append((char, idx))
        elif char in [')', '}', ']']:
            if not stack:
                print(f"Error in {filename}: Unmatched closing '{char}' near character index {idx}")
                mismatch = True
                break
            top, top_idx = stack.pop()
            if top != pairs[char]:
                print(f"Error in {filename}: Mismatched brackets. Closed '{char}' but last open was '{top}' near character index {idx}")
                mismatch = True
                break
                
    if not mismatch:
        if stack:
            print(f"Error in {filename}: Unclosed open brackets at end of file: {[s[0] for s in stack]}")
        else:
            print(f"{filename}: OK")
