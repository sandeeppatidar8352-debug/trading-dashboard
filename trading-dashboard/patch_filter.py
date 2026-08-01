with open('backend.py', 'r', encoding='utf-8') as f:
    lines = f.readlines()

new_lines = []
for line in lines:
    if 'send_telegram_notification(' in line:
        # Wrap the send_telegram_notification in a condition check
        indent = line[:line.find('send_telegram_notification(')]
        new_lines.append(indent + 'if signal.get("action") in ["BUY", "SELL"]:\n')
        new_lines.append('    ' + line)
    else:
        new_lines.append(line)

with open('backend.py', 'w', encoding='utf-8') as f:
    f.writelines(new_lines)

print("Patching complete!")
